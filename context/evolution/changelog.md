# Changelog

> **Frozen archive.** New entries go in [`changelog.d/`](./changelog.d/README.md), one file per change. Do not add entries here.

## 2026-11-05 — Canonical-event consumer inventory dispositions (playa-0i3qp.11.5.7)

- Added `scripts/canonical-event-consumer-inventory.ts`. It reproduces the consumer-inventory discovery rules (exactly 2,339 rows at `abf78383c`) and adds `disposition`, `owner` and `reason` columns to `docs/plans/canonical-event-consumer-inventory.tsv`. The dispositions are removed, historical, legacy-backend, migrated, annual-exception, external-id, owned by a Beads issue, or unclassified.
- Regenerated the manifest at `cc46265d9`: 2,450 rows. All 1,486 source candidates are classified: 947 owned, 489 legacy-backend, 25 migrated, 18 annual-exception, 2 external-id, 4 historical, 1 removed and 0 unclassified.
- A file is `migrated` only with no clock-year fallback (`new Date().getFullYear()`), no annual `eq(table.year, …)` predicate and no `active-year`/`camp-years` import left, and event-aware readers named only in comments do not count. Provider/calendar event ids no longer mark a file `external-id` when it also touches an event-affected table, so the Givebutter/Stripe webhooks, Givebutter activities, applications and scheduling consumers keep their cutover owners.
- `--check` and a root Vitest test fail when any new source candidate (or a file with a legacy camp-year/active-year signal) has no row, when a source candidate is unclassified, or when a classified file's stored disposition no longer matches its current classification. No runtime behaviour, schema or published contract changed.

## 2026-11-05 — Payment confirmation and travel-date nudge name the event (playa-0i3qp.11.4.14)

- `PaymentConfirmationEmail` and `TravelDateNudgeEmail` (`@playa-os/portal-data` email templates) take a required `eventName` and render it. The hardcoded "Burning Man {current year}" copy is gone, so regionals, non-Burning-Man camps and sends across a year boundary no longer get the wrong event. CMS content for both can use `{{eventName}}`, and `TEMPLATE_VARIABLE_MAP` lists it.
- Neither template has a production sender today (only email previews and the Resend template sync), so previews pass a neutral sample event name. A future sender must pass the event row's name.
- A guard test fails on `getFullYear()` or a bare `new Date()` in any `packages/portal-data/src/email/templates/*.tsx`. The `apps/wafflecamp` copies are out of scope (ADR-103).
- Not changed: the shared default email footer (`getEmailBaseDefaults`) still reads "{camp} • Burning Man".

## 2026-11-05 — MCP event scope review round 2 (playa-0i3qp.11.3.13)

- `playaos_list_shelters` lists event shelters only for an explicit `eventId`; a year-only call stays on the annual rows, so it returns what `playaos_create_shelter` writes for the same input.
- `playaos_camp_packing_list` and `playaos_camp_bins` read a year directly even when several events share it (packing is year-keyed, ADR-132 annual-only). Only an explicit `eventId` resolves an event, to pick its year.
- Camp tools acting as a member never disclose draft events: a draft `eventId` or a year matching only a draft fails with `NOT_FOUND`, and drafts are left out of `EVENT_REQUIRED` candidates. Admins still see them.
- `playaos_collect_dues` on the event path returns `/member/pay-dues?eventId=...`, so checkout opens the event whose balance it returned.
- An out-of-range `year` now reaches the shared resolver and fails with the `VALIDATION` envelope instead of the SDK's schema error.
- `playaos_list_dues` and `playaos_collect_dues` on the annual path compute the status for the requested year (`getAnnualPaymentStatus`, the portal's annual path) instead of filtering the `user_payment_status` view, which only holds the active year and returned nothing for other years. With neither param the status is still the view's active-year overview.

## 2026-11-05 — MCP annual path reads only year-scoped rows (playa-0i3qp.11.3.13 review)

- On the annual path (a year with no event), `playaos_list_dues`, `playaos_list_applications`, `playaos_list_shifts`, `playaos_list_documents` and `playaos_camp_shifts` return only `event_id IS NULL` rows, so an undated, unmapped event's rows with the same year no longer leak in. `@playa-os/db` `listDuesPayments`, `listApplications`, `listDocuments` and `listShifts` take an opt-in `annualOnly` filter; REST callers are unchanged. Calls with neither param stay organization-wide and each row carries its `eventId`; tool descriptions now say so.
- `playaos_create_shelter` with only a `year` writes the annual shelter again, even when the year has one event, because the admin and owner shelter paths edit only annual rows. An explicit `eventId` still places the shelter in that event. An ambiguous year still fails with `EVENT_REQUIRED`.
- `playaos_camp_shifts` takes `eventId` and `year` and returns each shift's `eventId`.
- The dues status overview outside the event path still comes from the year-keyed `user_payment_status` view (active camp year); making that view event-aware needs a migration and is out of scope.

## 2026-11-05 — MCP tools take an event (playa-0i3qp.11.3.13)

- Org-key MCP tools `playaos_list_dues`, `playaos_collect_dues`, `playaos_list_applications`, `playaos_list_shifts`, `playaos_list_documents`, `playaos_list_shelters`, `playaos_create_document` and `playaos_create_shelter`, and the account tools `playaos_camp_packing_list` and `playaos_camp_bins`, accept `eventId` and `year` under ADR-132. They resolve through the shared `resolveEventScope`. An unknown or foreign event fails with `NOT_FOUND`, a year that disagrees with `eventId` with `VALIDATION`, and a year that matches several events with `EVENT_REQUIRED` and the candidates. A year with no event keeps the annual read or write.
- Event-scope failures come back as the `/api/v1` error envelope (`{ error, code, details }`) in the tool's error text, so an agent can retry with a listed `eventId`.
- Event paths: dues reads use the event's dues lines and `event_user_payment_status`; applications, shifts and documents filter by `event_id`; shelters list the event's rows. Created documents and shelters carry the event id, and a shelter's owner must participate in the event. Reads with neither param stay organization-wide; creates need one of the two.
- `playaos_camp_packing_list` and `playaos_camp_bins` read the event's year. With neither param they use the configured active camp year and fail rather than using the calendar year.
- `playaos_get_org` adds `events`, `configuredActiveCampYear` and `activeEventId` (the active camp year's single event, else null). `playaos://dues` adds a per-event section.
- `@playa-os/db`: `listApplications` and `listDocuments` take `eventId`, `createDocument` and `createShelter` take `eventId`, and `listEventShelters` and `aggregateEventDuesByStatus` are new.

## 2026-11-04 — Production event cutover recorded (playa-0i3qp.19)

- ADR-132 records the 2026-11-04 production cutover: every `camp_years` row maps to one event, `event_participations` equals `member_camp_years` (227), and all 204 dues lines are on the 2026 event with totals matching the source. Fallback retirement criterion 1 is met for `wafflecamp` and `brc-pickleball-club`; `demo-camp-ember` (no `camp_years`; 1 application, 5 shifts) is the exception.

## 2026-11-04 — Dues and payment reads take an event (playa-0i3qp.11.3.15)

- `GET /api/v1/dues`, `GET /admin/payments/summary`, `GET /admin/payments/export` (Monarch CSV), `GET /admin/payments/page` and `GET /members/me/payment-overview` accept `eventId` or `year` under ADR-132. An unknown or foreign event returns 404, and a year that matches several events returns 409 `EVENT_REQUIRED` with the candidates. A year with no event keeps the annual read.
- Event paths: `/dues` reads `event_user_payment_status` and adds `eventId` to each row. The summary totals the same view. The export lists the event's dues lines on succeeded payments at the line total, not the payment root, because one payment can cover several events. The page reads the event's dues lines and `event_dues_summary`, and offers only the event's participants for a manual payment. The member overview reads `event_member_dues_status`, the payments with a dues line for the event, and the event's donation widget.
- The admin payment reads no longer fall back to the calendar year. With no scope they use the configured active camp year and return 400 when none is configured. `/dues` with no scope stays organization-wide, and the member overview with no active year still returns 503.
- `year` on these routes must be 2000–2100. `/dues` previously accepted any integer.
- `@playaos/api-client`: `dues.list`, `payments.adminPage`, `payments.adminSummary`, `payments.exportMonarch` and `members.paymentOverview` take `eventId`/`year`. `adminSummary` and `paymentOverview` now take params first and options second, and still read a `signal` passed in the first argument. `AdminPaymentsPage` and `MemberPaymentsOverview` gain `eventId` (null on the annual path); `DuesStatus` gains an optional `eventId`. `@playaos/react` `useDues` accepts `eventId`.

## 2026-11-04 — Admin year edits reach the main event (playa-0i3qp.24)

- `runAdminMemberOperation` mirrors attendance, arrival, departure and bike interest onto the year's main event (`event_participations`, `camp_participation_details`) in the same transaction as the `member_camp_years` write. Nothing is written when the year has no main event, more than one, or the member has no participation in it; an admin edit never creates a participation.
- Writing a field bumps the event row's `updated_at`, which would hide older annual values for untouched fields. So the written group (participation: attendance and dates; details: bike interest) also carries pre-edit `member_camp_years` values under the backfill rule: non-null, different, and filling a gap or newer than the event row.
- Arrival and departure are written only as a pair that satisfies `event_participations_dates_check`, merged with the event's existing dates. The admin's explicit dates are checked against the event row first; carried pre-edit dates are added only if the pair stays valid and never replace a date the admin set. A skipped date logs a structured `event_dates_sync_skipped` warn with `reason` (`explicit_date_conflict` or `carried_date_conflict`) and org, profile, event, participation ids only; the annual edit and the other fields still save.
- The main-event read fallback in `listBikeInterestForEvent` stays for rows saved before this change. `scripts/sql/playa-0i3qp.24-backfill-main-event-interest.sql` copies them with the same date-pair guard and reports `skipped_dates` (not a migration; dry run by default, needs explicit approval before running against production).
- Not changed: the member profile form with `campLogisticsEnabled=false` writes bike interest nowhere when an event is selected.
- Lock order: `decideEventParticipation` now takes the org row lock (`runWithOrgLock`) before locking the participation, the same order admin member edits use (org, profiles, participation), so the two cannot deadlock on the audit-log foreign-key checks. The backfill script locks `member_camp_years`, `event_participations` and `camp_participation_details` in `EXCLUSIVE` mode, so writers and `SELECT ... FOR UPDATE` wait while plain reads continue.

## 2026-11-03 — Member photo exports are scoped to one event (playa-0i3qp.11.4.5)

- **Breaking:** `POST /api/v1/photo-exports` requires `eventId` (a canonical `events.id` in the key's camp; another camp's event returns 404). The `year` field is removed and any value is rejected with 400 "year is no longer supported; pass eventId". `@playaos/api-client` 0.58.0 makes `CreatePhotoExportInput.eventId` required.
- The attending filter reads `event_participations.attendance_response` for that event instead of the camp-year attendance. The queue consumer checks that the message's `eventId` matches the job's, and fails jobs enqueued before this change with a message asking for a new export rather than guessing an event.
- New `GET /api/v1/events` (`org:read`, no member token) lists the camp's events by status, default `published`, through `listOrgEvents` in `@playa-os/portal-data/org/events`. `@playaos/api-client` adds `events.list`.
- Wafflecamp's photo export has no event selector, so it uses the camp's single published event. With none or several, it fails with a validation error asking for an event to be selected.
- Follow-up: an export always requires a participation row for its event — `attending` omitted/`"all"` only drops the `attending`-response condition, never the event scope. `GET /api/v1/members` accepts `eventId` (attending then reads that event; alone it lists the event's participants, and enrichment reports the event response), and Wafflecamp's gallery resolves the same event as `createExport` so gallery and ZIP list the same people. The event-selection validation error surfaces as HTTP 400 (jobs route) and as an inline alert on the photos page instead of a 500.
- Declined and cancelled participations count as no participation for photo exports and for `GET /api/v1/members?eventId=` (`MEMBER_VISIBLE_PARTICIPATION_STATUSES`). With `eventId`, the members list always stays inside the event's visible participants, `attending=false` included. Unknown or foreign `eventId` returns 404 (ADR-132). List enrichment shows the event's response and never falls back to the camp-year response. `GET /api/v1/events` documents its 400 with the shared error schema.
- **API behavior change, every JSON-body route:** a malformed JSON body or a request `Content-Type` the route does not declare now returns 400 `VALIDATION` instead of 500 `UNKNOWN`. Hono and @hono/zod-openapi reject these with an `HTTPException` (400 or 415), which the error handler used to treat as an unknown error and send to Sentry. No route returns 415, so the OpenAPI document is unchanged. The event filter on the members list is now one correlated `EXISTS` on the event's participation row, and `listOrgEvents` checks each status against `EVENT_STATUSES` instead of casting.
## 2026-11-03 — Member reminders and kitchen briefing scoped to events (playa-0i3qp.11.4.4)

- The weekly member-reminder job now runs once per published event whose operating window (main dates plus phases) has not ended in that event's timezone. It no longer picks each camp's active year. Each reminder type reads that event's participants, balances, documents and camp logistics.
- The daily kitchen briefing runs once per published event whose window includes that event's local date. It uses the event's menu, headcount and timezone.
- `reminder_sends` and `kitchen_briefing_sends` gain `event_id`. Their claim keys are now (org, event, type, profile, ISO week) and (org, event, date). Two events in the same week or on the same date each send once; a retry sends nothing new.
- Rows written before this change keep a NULL `event_id` under separate legacy unique indexes, following `kitchen_daily_notes`. They neither block nor satisfy an event claim. Profile-wide reminders (directory photos) deliberately claim that eventless key, so they send once per member per week however many events are open.
- Reminder subjects name the event, and links carry `?eventId=` so a member in two events lands in the right one. Onboarding item links are absolute on the camp host. `/member/documents` and `/member/profile` still load the active camp year; making them event-aware is `playa-0i3qp.11.3.6`.
- Attendance nudges reach participants with an `undecided` or unanswered (NULL) attendance response.
- Event onboarding readiness reads dietary answers from the event participation, falling back to the profile answer. A waiver counts only when its signature carries the event, whether the document is event-scoped or reusable org-wide; a legacy eventless signature never satisfies a new event.
- Admin team titles in event onboarding readiness come from teams linked to the event, or from year-keyed teams only through the event's legacy camp-year mapping. When an event has no admin teams at all, the team-assignment requirement does not apply. See [event operations intent](../intent/feature-event-operations.md) and [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md).
- Review fixes: an event with no phases stays in scope (its window falls back to its own dates); event links set `eventId` with `URL` so fragments survive and an existing `eventId` is replaced; events with camp logistics disabled get no logistics reminder and no transport requirement; event readiness and the onboarding email include applicable, version-matched required event requirements (first-timer rule as in the portal), with unfinished self-attested ones linked to the portal requirements gate.
- Event readiness drops the dues requirement when the event has no fee tiers and the member no fee assignment, and drops the waiver requirement when the event has no published waiver, unless already satisfied. Events with camp logistics disabled also drop the arrival and departure date requirements, since the portal hides those fields. Annual readiness is unchanged.
- A member's own base fee assignment decides dues applicability when present, so a $0 assigned tier never asks for payment even when the event offers paid tiers. The portal's event shelter wizard is mirrored as a readiness step: a confirmed attending (non-applicant) participant of a camp-logistics event with an unfinished wizard and no confirmed event shelter assignment is below 100% and gets a "Complete shelter setup" onboarding item. Reminder and briefing ledger rows cascade when their event is deleted.
- Event dues apply only through active, non-RV base tiers or a base fee assignment, as the pay-dues page offers them. Document reminders count only signatures carrying the event, matching the portal document gate.
- Free ($0) tiers and assignments do not make dues apply. Event requirements reach readiness only for confirmed participants who answered attending, as in the portal gate. Readiness reports 100 only when every requirement is complete.
## 2026-11-04 — Explicit year for undated events (playa-0i3qp.22)

- `eventMatchesYear` (`@playa-os/db`) accepts any explicit year for an event with no start date and no legacy camp-year mapping, so `eventId` + `year` resolves on every surface that uses the shared ADR-132 rule. A dated event, or an undated event mapped to a different year, is still rejected as a year mismatch. Such an event is never a year-only candidate.
- `resolveYearedEventScope` (REST dues and bike-interest routes) answers an undated event sent without `year` with 400 `"This event has no start date. Specify year to read it"` (field `year`), replacing the interim "assign a start date" wording from #2253/#2254.
- ADR-132 rule 1 amended to say so.

## 2026-11-04 — Admin dues status reports sign-in correctly (playa-0i3qp.23)

- `has_logged_in` on `member_dues_status` and `hasLoggedIn` from `listEventMemberDuesStatus` passed the profile id to `has_user_logged_in()`, which looks up `auth.users.id`. Both were false for nearly every member. They now pass the member's `supabase_user_id`.
- Migration `20261104120000` replaces the view with the same columns and restates `security_invoker = true`, because `CREATE OR REPLACE VIEW` resets view options it does not list. The Drizzle `memberDuesStatus` definition now matches the database, including `has_logged_in`.

## 2026-11-03 — Event scope on bike interest (playa-0i3qp.11.3.2)

- `GET /bike-rentals/interested-not-reserved` accepts `eventId` or `year` (ADR-132) and returns `eventId` alongside `year`. An event reads participation interest from `camp_participation_details`, excluding declined, cancelled and not-attending members.
- With no scope it uses the configured active camp year and returns 400 when none is configured; the calendar-year fallback is gone from this route. `getActiveCampYear` itself is unchanged (playa-0i3qp.21).
- DustJunkie reservations stay camp-wide.
- On the year's main event, reads fall back to the member's `member_camp_years` interest (same org and year) when `camp_participation_details` has no answer or is older; ties keep details. Secondary events get no fallback (interim; playa-0i3qp.24).
- Known gap: event-path attendance and arrival come only from `event_participations` (tracked in playa-0i3qp.24).
- An undated event requested by `eventId` alone returns 400 asking for a start date (interim; shared fix tracked in bead playa-0i3qp.22).
- **Breaking (`@playaos/api-client`, release note):** `bikeRentals.interestedNotReserved(params?, opts?)` now takes `EventScopeParams` first. A caller that passed `{ signal }` as the first argument must move it to the second: `interestedNotReserved(undefined, { signal })`. The response type gains `eventId`.

## 2026-11-03 — Organizers decide event participation (playa-0i3qp.17)

- The admin event workspace (`/admin/events`) lists the selected event's participants for full admins. Rows in `pending`, `legacy_unknown` or `waitlisted` get confirm / waitlist / decline actions (a waitlisted row cannot be waitlisted again). Confirmed, declined and cancelled rows are left alone. Scoped finance admins still see totals only.
- `decideParticipation` reauthorizes the event the roster was rendered for with the admin's own role (`manage`), never the current preference. `decideEventParticipation` (`@playa-os/portal-data/members/event-participation-status`) locks the row, sets `status` and `decided_at`, and writes a `profile_edit_logs` entry with the from/to status in one transaction. It then invalidates `/admin/events`, the member layout and the member's admin detail page.
- Backfilled `legacy_unknown` participants keep their write rights: they can edit their own event details but still cannot create shelters or sign up for shifts until an organizer confirms them.

## 2026-11-03 — Event scope on admin dues reads (playa-0i3qp.11.3.3)

- `GET /admin/dues/status`, `/admin/dues/summary` and `/admin/dues/payors` accept `eventId` or `year` (ADR-132). With neither they use the configured active camp year and return 400 when none is configured; the calendar-year fallback is gone from these routes.
- Event status rows keep `year` and `hasLoggedIn` populated and add optional `eventId` and `participationStatus`. Event payors are filtered to succeeded, unrefunded lines and sorted by name, as on the annual path.
- `@playaos/api-client` `admin.dues.status` / `summary` / `payors` take `EventScopeParams`; `payors` no longer requires `year`. All additive.
- The five reads without event backing queries moved to playa-0i3qp.11.3.15.
- An undated event requested by `eventId` alone returns 400 asking for a start date (interim; playa-0i3qp.22).

## 2026-11-03 — Public views and RLS helper functions closed to browser roles (playa-0i3qp.20)

- Every non-extension `public` view is now `security_invoker`, so table RLS applies to whoever reads it. The advisor reported 29 `security_definer_view` findings in total; this migration fixes the non-extension views it covers, which ran with their owner's privileges and were granted to `anon` and `authenticated`, exposing every camp's rows through PostgREST. The remaining findings are the extension-owned views below, which this migration cannot fix.
- `anon`, `authenticated` and `rls_client` lose all grants on public views; `service_role` keeps SELECT. App code reads views only through `dbAdmin`. Four views stay readable by `authenticated` under table RLS, as designed when they were added: `event_daily_headcount`, `event_participation_summary`, `event_shift_coverage_summary` and `member_current_year`. A new browser-facing view must be `security_invoker` and granted explicitly.
- The five RLS predicate helpers (`current_is_org_admin` and peers) are executable by `authenticated` only, because their policies apply to it; `anon` and `PUBLIC` lose EXECUTE. The pgaudit event-trigger functions lose browser EXECUTE.
- Extension-owned views (`pg_stat_statements*`, `hypopg*`) belong to `supabase_admin`. The migration cannot change their grants.
- `public-view-grants.integration.test.ts` (in `pnpm test:rls`) fails if a view loses `security_invoker` or a browser role gains a view grant.

## 2026-11-03 — Demo mode suppresses all queued outbound work (playa-0i3qp.11.4.2)

- The queue worker classifies every queue as `external` or `internal`. On a demo deployment (`PLAYAOS_DEMO_MODE=1`) it acknowledges external messages without running their consumer. Push (Expo), outbound customer webhooks and Givebutter discount cleanup were previously unguarded; email paths were already suppressed. `webhook_side_effects` stays `internal`: its consumer already skips the Resend email in demo mode and still records the in-app payment notification. An unclassified queue fails closed.
- Scheduled jobs declare a required `demoSafe` flag. On a demo deployment the internal jobs route skips every job that is not demo-safe, before taking a lease. Five jobs are demo-safe: `ping`, `profile-photo-sweep`, `webhook-alerts`, `scheduled-job-alerts` and `broadcast-preparation`. `broadcast-preparation` has a DB-only demo branch that marks the broadcast failed without contacting Resend; skipping it would loop the queue consumer through deferrals.
- Tests fail if a queue is added without a classification, and dispatch tests assert no consumer runs for any external queue in demo mode. See [event operations intent](../intent/feature-event-operations.md).

## 2026-11-03 — Merge queue on main

- `ci.yml` also runs on `merge_group`, so the five required checks report on merge-queue builds. A merge group has no PR diff: `ci_gate` selects every suite and unit tests run in full with the coverage gate.
- Once this lands, `main` moves to a GitHub merge queue with strict up-to-date checks off, so armed PRs stop going `BEHIND` after every merge. See [ADR-131](../../docs/decisions/131-github-merge-queue.md).

## 2026-11-03 — Portal event cache isolation guard and googleEventId rename (playa-0i3qp.11.4.3)

- Added a regression test that keeps portal routes reading event context out of static and ISR caching, and limits data caches to reviewed event-agnostic sites. A new cache or a reviewed cache that starts touching events fails the test until it is keyed by event. It also proves two requests on one path each resolve their own event.
- Renamed the Google Calendar helpers' event identifier from `eventId` to `googleEventId` in `@playa-os/portal-data/google/calendar`, so it cannot be mistaken for a canonical organization event id.
- Event-aware mobile offline mutations moved to playa-0i3qp.11.4.7, blocked by the event-aware member API contracts in playa-0i3qp.11.3.

## 2026-11-03 — Org events and event-aware client params (playa-0i3qp.11.3.2)

- `GET /api/v1/org` lists the organization's `events` (id, name, slug, status, startDate, endDate). There is no "active event": a client picks one and sends `eventId` (ADR-132, PR #2249).
- `activeCampYear` is deprecated in OpenAPI and the `@playaos/api-client` type: display and legacy use only, never an event scope. Its calendar-year fallback stays until the coordinated release (`playa-0i3qp.11.3.14`), which also moves wafflecamp off it.
- `PUT /onboarding/progress/{itemId}` without `year` or `eventId` uses the camp's configured active camp year, and fails with 400 when none is configured. It no longer falls back to the server's calendar year.
- `@playaos/api-client` sends `eventId` for `scholarships.stats` / `adminPage` and `onboarding.progress` / `customItems` / `setProgress`, which the server already accepted. New exported types: `EventScopeParams`, `OrgEvent`. No version bump yet (release bead `.11.3.14`).

## 2026-11-03 — PR CI runs only affected unit tests

- On `pull_request`, the Unit Tests job runs `vitest run --changed=HEAD^1` (the PR merge commit's base) without coverage. Push to `main` still runs the full suite with the 80% coverage gate.
- `forceRerunTriggers` in `vitest.config.ts` force the full suite for `package.json`, `pnpm-lock.yaml`, `tsconfig*.json`, Vitest configs and setup files. Vitest's own default config trigger (`**/{vitest,vite}.config.*/**`) never matches a file, so the triggers use plain globs, guarded by `src/__tests__/vitest-force-rerun-triggers.test.ts`.
- Tests that read source from disk instead of importing it (auth guards, namespace and migration checks) are invisible to `--changed`, so PRs also run every root test matching `readdirSync|globSync|readFileSync|statSync|import\.meta\.glob`, selected by `scripts/ci/scanner-tests.mjs` (75 files, ~41 s locally). The match is a text heuristic: a test reading files through another API is not selected.
- Trade-off: a break outside both selections can first appear on `main`.

## 2026-11-03 — Event scope rule for published contracts (playa-0i3qp.11.3.1)

- [ADR-132](../../docs/decisions/132-event-scope-on-published-contracts.md) sets one event-scope contract for `/api/v1`, embed and MCP: explicit `eventId` (`event_id` on embed), with legacy `year` still accepted.
- `resolveYearOnlyEvent` / `eventMatchesYear` (`@playa-os/db`) treat a year's candidates as the legacy provenance mapping plus events starting in that year, one per event id. `resolveEventScope` (`@playa-os/portal-data/org/event-scope`) maps 0 candidates to the annual path, 1 to that event, and more than 1 to `event_required`.
- `services/api` adds `EventRequiredError` (409 `EVENT_REQUIRED` with candidates), `resolveRequestEventScope`, and the `eventScopeQuery` / `eventScopeBody` / `EventRequiredErrorSchema` helpers. No route uses them yet; adoption follows in `.11.3.2`–`.11.3.13`.
- Production had no event rows on 2026-11-03, so year-only production traffic keeps the annual path. See [public API and embeds intent](../intent/feature-public-api-and-embeds.md).

## 2026-11-03 — Event identity on queue payloads (playa-0i3qp.11.4.1)

- `push`, `admin_notification` and `photo_export` queue payloads accept an optional canonical `eventId` (`events.id`). Consumers copy it into notification data for deep links. A message without it is treated as org-wide, and no consumer infers an event from a year or the current date. A malformed `eventId` fails the message rather than being guessed.
- An event-scoped push must name its recipients (`userIds`): roles are org-wide, so a role cannot be narrowed to one event in the consumer. The schema and the consumer both reject the combination.
- The outbound webhook queue field that holds the delivery idempotency key is renamed from `eventId` to `deliveryKey`, so it cannot be mistaken for a canonical event. The consumer type still accepts the old name for messages enqueued before the rename. The customer-facing webhook body keeps its `eventId` field unchanged.
- Event-scoped producers, reminders and photo export follow in `playa-0i3qp.11.4.4` and `.11.4.5`. See [event operations intent](../intent/feature-event-operations.md).

## 2026-11-03 — Camp CI suites run only for their own dependencies

- `scripts/ci/camp-scope.mjs` no longer runs every camp suite for any non-camp path. A camp suite runs for its own app, the published `@playaos/*` packages it consumes (wafflecamp: api-client, ui, ui-default, ui-kit; brc: those plus react; mobile: none), the `services/api` and `apps/auth` HTTP contracts (camps call `auth.playaos.app` OAuth), root config files, `.github/` and `scripts/ci/`. Core runs for every other non-documentation path.
- Unrecognised top-level paths and malformed input still select everything. A test fails if the encoded package-to-camp map drifts from the camps' `package.json` dependencies.
- Type Check and Build `timeout-minutes` rise from 20 to 30: job time scales with concurrent PRs on the self-hosted runners.

## 2026-10-26 — Consistent member-name search

Directory, administrator member/application and contact searches share accent-insensitive
literal and typo-tolerant name matching. Application search runs before rows are
fetched; list/count and tenant/privacy rules stay aligned. Query-first similarity
keeps long names searchable by shorter queries. Normalized name substrings stay
literal even when the dictionary converts full-width punctuation to ASCII. Email remains a separate literal
match only on surfaces already allowed to search it. Multi-tenancy intent is
unchanged: existing camp boundaries remain mandatory. See
[ADR-130](../../docs/decisions/130-consistent-member-name-search.md).
## 2026-11-03 — CI no longer restores the pnpm store cache

- `actions/setup-node` in `ci.yml` no longer sets `cache: pnpm`. On the ephemeral self-hosted pods every job restored a ~1.3 GB gzip pnpm store from the Actions cache (~110 s download plus ~80 s single-threaded extract), so "Setup Node.js" took 134–293 s. `pnpm install` now fetches from the registry instead; Setup Node.js plus install dropped to 52–112 s per job.

## 2026-11-02 — Event-scoped dues selection and Givebutter attribution (playa-0i3qp.11.6)

- Added `event_dues_preferences`: one selected event fee tier per participating profile, bound by composite FKs to same-event participation and an event-owned fee tier. Annual tier selection stays on profiles.
- Persisted `payments.givebutter_campaign_id` from the verified Givebutter transaction; dues and ticket lines resolve to events only through configured campaign/item mappings, never by year.
- Added `event_id` to `commitments` and `add_ons`. Event selections may use the event's own or reusable organization definitions (`event_id IS NULL AND year IS NULL`); triggers enforce that rule because a composite FK cannot express it, and portal reads share the `definitionScope` predicate.
- A Givebutter ticket that arrives before its transaction (pending payment, no campaign yet) stays unresolved and never auto-activates from unrelated dues; once `transaction.succeeded` settles and attributes the payment it attributes any still-unresolved ticket line on the payment and re-checks every in-scope ticket-linked attendee (shared `processors/ticket-activation.ts`, approved-only, nonmember payers included), so both delivery orders activate the same way; a paid event ticket for an attendee without event participation is flagged (`transaction_reconciliation_skipped`, reason `event_ticket_no_participation`, plus warning and Sentry event) rather than skipped silently; `getMemberCommitmentValues` moved out of the `"use server"` commitments actions into a server-only `queries.ts`.
- Member dues/commitment saves re-authorize the scope the page rendered (bound into the action), never the event preference cookie; same-named reusable and event-owned commitments resolve to the event-owned one in both page and save; a definition's event/year cannot change while member selections reference it.
- Givebutter: a campaign with no configured mapping is unresolved (no annual tier/year/add-on fallback); replays attribute from the incoming or stored campaign after the ownership check; event tickets auto-activate only from `event_member_dues_status`, and unresolved lines never activate. Per-item attribution is deferred to playa-0i3qp.11.7.
- See [dues and payments intent](../intent/feature-dues-and-payments.md), [event-scoped dues decision](../decisions/066-event-scoped-dues-selection.md), and [ADR-129](../../docs/decisions/129-event-scoped-dues-selection-and-provider-attribution.md).

## 2026-11-02 — Event replacements for remaining annual reports (playa-0i3qp.11.1.5)

- Added server-only, event-keyed projections for ticket gaps, per-participant dues breakdown and payment status, vehicle-pass capacity, and build- and strike-window headcounts. None of them infers an event from a year, the current date or an active camp year.
- Build and strike windows use the selected event's own start and end dates instead of year-based bounds. Payment status keeps the existing paid/partial/unpaid thresholds over event-keyed fees and non-refunded dues lines.
- Recorded `member_current_year` and the organization-owned inventory views as justified exceptions. Every view declaration now has an inventory row with its event treatment, which completes the `.11.1` view inventory.
- Annual views and their consumers are unchanged. See [event operations intent](../intent/feature-event-operations.md) and [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md).

## 2026-11-02 — Bind event profile saves to the rendered event

The member profile form carries the selected event ID it was rendered for. The update action reauthorizes that exact event before writing attendance, travel dates, and camp logistics, preventing a preference change in another tab from redirecting the write to a different event. Member lifecycle intent now describes organization membership separately from event participation. Event dues checkout remains tracked in Beads issue `playa-0i3qp.11.6` for a schema-backed cutover.

Event fee-tier resolution now scopes to the event instead of also requiring a matching calendar year; annual fee-tier resolution continues to require the year. Profile attendance submissions without a selected event now fail validation instead of being silently discarded.

Approval of a pending shelter join request now rechecks that the same organization-owned event is still published. Existing confirmed retries and declines keep their prior behavior.

## 2026-11-01 — Hardened event navigation context (playa-0i3qp.11.2.1)

- Middleware replaces malformed event IDs with a UUID-shaped miss before forwarding headers, avoiding ByteString exceptions; malformed IDs are not persisted as navigation preferences.
- Scoped admins receive event description access rather than event lifecycle management. Event-aware page/action entry points revalidate context because shared layouts do not rerender for soft query navigation.
- No schema or production data changed. The event navigation preference remains an HttpOnly cookie, while canonical event identity stays relational.

## 2026-11-01 — Selected-event admin workspace (playa-0i3qp.11.2.2)

- Added an Events workspace that requires an explicit organization-owned event selection and shows the selected event's participation and finance rollups.
- Added event switching and preference clearing beside those event-specific reads; annual routes remain unchanged. Scoped finance admins can select published events, while full admins can select any lifecycle state.
- Revalidates event context in the event page because shared layouts do not rerender for soft query navigation. Middleware now forwards malformed IDs as UUID-shaped misses instead of throwing on unsafe header values.
- See [event operations intent](../intent/feature-event-operations.md), [canonical event decision](../decisions/065-canonical-event-operations.md), and [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md).

## 2026-11-01 — Event finance rollup (playa-0i3qp.11.1.3)

- Added `getEventFinanceSummary(orgId, eventId)`, composing event dues, budget, vendor liability and confirmed-participation projections without deriving scope from a calendar year.
- Kept annual finance summary behavior intact and exposed the event query through the portal-data query boundary.
- Added org/event-scope assertions and empty-event handling. No schema migration or production data change was needed.

## 2026-11-01 — Event arrival and liability alerts (playa-0i3qp.11.1)

- Added a server-only, event-keyed alert projection for confirmed attendees arriving within two event-local days who have unsigned, active and published required documents or waivers assigned to that exact event.
- The query requires explicit organization and event IDs; signatures are matched by organization, event, document and participant. Pending or non-attending participants, signed forms, unpublished forms and forms from another event do not create false alerts.
- Added cross-timezone boundary, required-document and waiver fixtures, unpublished-document exclusion and server-only grant coverage. Isolated runtime RLS passed (39 DB files: 332 passed/1 skipped; portal-data 8 passed). No production migration applied.

## 2026-11-01 — Event task report projections (playa-0i3qp.11.1)

- Added event-keyed build-week boards, multi-person task lists, overdue tasks, task hierarchy, phase counters and team counters with org/event-scoped server helpers.
- Kept legacy task views restricted to null-event records so annual reports do not blend event-owned work, even when an imported event task retains a year.
- The hierarchy helper calls a parameterized server-only function that filters the recursive seed by organization and event before walking child tasks.
- Added same-year event, cross-organization, hierarchy, annual-isolation and server-only grant coverage. Isolated runtime RLS passed (38 database files, 331 passed/1 skipped; portal-data 8 passed); DB build/typecheck and query tests passed. No production migration applied.

## 2026-11-01 — Event kitchen and shelter report projections (playa-0i3qp.11.1)

- Added event-keyed menu quantity and shelter occupancy views, scoped query helpers, and report inventory entries.
- Event menus use their event's daily projected headcount; shelter occupancy counts confirmed assignments within the same event.
- Kept annual kitchen and shelter views unchanged. Isolated migration replay and runtime RLS passed (DB 330 passed/1 skipped; portal-data 8 passed); no production database was used.

## 2026-10-31 — Separate event finance projection from annual dues reports

- Added an event-keyed dues summary projection so same-year event tiers, donations and other receipts can be totaled by canonical event, including yearless event-linked receipts.
- Event tier totals join on organization and canonical event regardless of retained legacy year; donation/other totals group once per event. The shared query uses this projection only for explicit event requests.
- Kept the existing annual `dues_summary` projection stable during staged consumer and writer cutover; event queries select the new projection while year queries continue to use the legacy one.
- Added integration coverage for mixed-year event donations, yearless receipts against a year-bearing event tier, and unchanged annual donation totals. No production migration applied.

## 2026-10-31 — Event-scoped shift reads (playa-0i3qp.11.1)

- Shared shift listing and admin planner queries accept an explicit event ID and scope it with the organization. When both event ID and legacy year are supplied, event identity takes precedence; year-only filtering remains for callers still being migrated.

## 2026-10-31 — Event-scoped daily headcount (playa-0i3qp.11.1)

- Added `event_daily_headcount` and `getEventDailyHeadcount(orgId, eventId)` for date-specific, confirmed attendance and dietary totals.
- Date bounds use event dates and configured phases, without fixed camp-specific padding for general events. Unknown arrival/departure dates are reported separately and prorated in `projected_present` using known attendance ratios, or evenly across the event window when no attendance dates are known.
- The security-invoker view separates same-year events and includes zero-attendance days. Existing annual headcount consumers remain on the old view until cutover.

## 2026-10-31 — Event-keyed participation summary (playa-0i3qp.11.1)

- Added an event-keyed report projection for confirmed, attending, awaiting-response, not-attending, waitlisted, pending, legacy-unknown, build and strike counts; zero-participation events remain visible.
- Query helpers filter both organization and event. The view uses `security_invoker`; isolated runtime coverage confirms admins can read it and ordinary members cannot.
- Existing annual headcount, finance and logistics views remain pending cutover. No production data was used.

## 2026-10-31 — Event operations and logistics backfill rehearsal

- Added a repeatable logistics backfill runner for shifts/signups, checklist requirement snapshots and completion evidence, shelter placements and payer requests, SAP, bike rentals, shopping, commitments/add-ons, tasks/comments, menu items/ingredients and kitchen notes.
- The runner enforces same-organization event references and same-event participation, retains completion source IDs/timestamps, supports dry-run rollback and records unresolved provenance rather than inventing links. Year-only meetings remain blocked until explicitly assigned to an event or excluded as organization-wide.
- The synthetic isolated-database integration test passes. Full runtime RLS verification against the task-only database passed (324 database tests + 1 intentional skip, and 8 portal-data tests). The pgAudit suite passed both independently and in the full run. The repository suite passed (11,917 tests, 364 skipped), root TypeScript passed, and the production build completed. Biome reported warnings only. No production data was touched.
- Operations and finance backfill PRs are open; product consumer cutover, event management/registration UI and the hosted sales demo remain outstanding.

## 2026-10-30 — Event backfill reconciliation

- Event mappings can retain a tenant-scoped candidate event while lifecycle evidence remains unresolved, allowing corrected legacy rows to reconcile canonical fields without clearing the cutover blocker. Excluded rows still carry no target reference. Regression coverage exercises corrected work-weekend attributes and active-to-finalized camp-year lifecycle updates.

## 2026-10-30 — Event-specific preparation requirements

- Added canonical event requirement snapshots sourced from reusable organization checklist items. Snapshot content and template version belong to the event; completion evidence belongs to the exact event participation and records actor/time/version.
- Added composite tenant/event/participant constraints and participant/admin read-only RLS; browser writes remain revoked for authorized server-domain operations.
- Added an isolated runtime regression for same-year event separation, cross-event completion rejection, participant visibility, admin visibility and direct-write denial. The isolated runtime suites passed (324 DB + 8 portal-data tests).
- The event registration/requirement editor and demo fixture seeder remain follow-up consumers.
- See [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md), [event intent](../intent/feature-event-operations.md), and [decision index](../decisions/065-canonical-event-operations.md).

## 2026-10-30 — Event capability defaults and scholarship enforcement

- Added event capability resolution from organization preset defaults, explicit organization feature limits, and event preset/overrides. Organization disables are authoritative; organizations without preset data preserve legacy allow defaults.
- Added a reusable portal-auth guard for published description visibility, admin management/roster access, participant self access, archived participant read-only behavior and cross-organization rejection.
- Event-scoped scholarship creation now requires a same-organization published event with DuesPayments enabled before creating any discount records.
- Added focused capability and event scholarship lifecycle/tenant regression coverage. Broader event lifecycle and participation authorization remains in progress.

## 2026-10-30 — Event identity for finance and procurement

- Added nullable `event_id` to fees, dues collections/payments, fee assignments, discounts applied, scholarships, pricing windows, budgets, vendor quotes/payments and Givebutter widgets. Legacy annual rows retain their year path; event-native rows can omit it.
- Added explicit event eligibility for reusable discount codes. Provider transaction and refund identity remains organization-wide, allowing one payment to allocate dues lines across multiple events.
- Added event-aware budget and scholarship API filters/identifiers, event-native scholarship code eligibility writes, and kept annual scholarship/widget consumers compatible with nullable year values.
- Verification: isolated Supabase runtime suites passed (323 database + 8 portal-data tests); focused finance/API tests passed (57 tests); full workspace passed (11,896 passed, 360 skipped); workspace typecheck, whole-repo Biome, API, portal and marketing builds passed. Backfill, remaining finance consumer cutover and the hosted demo are still open.

## 2026-10-30 — Event schema review hardening

- Added organization-only composite foreign keys for nullable event children, database-derived shelter assignment scope, event-aware reusable-document signature uniqueness, and organization-scoped legacy SAP reads/writes.
- Serialized event-phase changes with bike rental inserts, including empty events, and added PostgreSQL regressions for cross-tenant references, omitted event IDs, reusable signatures and the rental race.
- Applied the migration to an isolated Supabase database; the 59-case event integration suite, runtime RLS suites (315 DB + 8 portal-data tests), SAP query tests (29), SAP action tests (25), and affected package typechecks passed. PR review and merge remain pending.
- See [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation) and [event operations intent](../intent/feature-event-operations.md).

## 2026-10-29 — Event identity for preparation and meals

- Added canonical event scope to member checklist progress/custom items, member commitment/add-on selections, tasks/comments, menu items/ingredients and kitchen daily notes. Reusable checklist and commitment/add-on definitions remain organization-owned; null-year commitment/add-on definitions are reusable templates.
- Event-owned member records require same-event participation, task/menu children inherit their parent's event scope, and event-specific daily notes use `(org,event,date)` identity. Event records may omit year while legacy annual rows retain it.
- Added runtime coverage for same-year isolation, exact parent integrity and child event propagation when a parent changes event. See [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md).

## 2026-10-29 — Event identity for camp logistics

- Added nullable canonical event identity to shelter placements and payer requests, SAP allocations/assignments/day allocations, bike rentals and shopping records while keeping reusable shelter, bike and inventory assets organization-scoped.
- Event-only records can omit calendar year; legacy rows still require it. Event-sensitive unique indexes and same-organization/event/participant references keep multiple same-year operations isolated while retaining legacy evidence.
- Bike assignments are checked against event and phase operational windows, including date edits; a write-based asset version serializes concurrent reservations. Existing consumers remain on the staged legacy path pending backfill and cutover. See [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md).

## 2026-10-29 — Event-scoped application and signature integrity

- Preserved the legacy active-member application upsert with an explicit null-event conflict predicate after annual uniqueness became a partial index.
- Added database event inheritance for document signatures when existing writers omit `event_id`; conflicting canonical parent events now reject the signature. Parent-row locks serialize event changes with signature writes, and a `SECURITY DEFINER` guard preserves this check under authenticated RLS. Org-only composite references still protect legacy null-event rows; existing null-event signatures remain legacy until explicit provenance backfill.
- Added a write-based signature serialization point so two parent event changes also conflict under `REPEATABLE READ`, with a two-transaction regression test.
- Added regression coverage for partial-index upserts and event inheritance/mismatch, and documented the migration's bounded transactional index constraint exception for Squawk.

## 2026-10-29 — Event scope for shifts and meetings

- Added nullable canonical event identity to shared shifts and meetings. Signups, meeting options and RSVPs inherit scope through their parent, with same-org/event foreign keys and event-participation checks; legacy year-only rows remain valid.
- Kept existing consumers and annual behavior unchanged for the staged backfill and consumer cutover. See [canonical event operations](../intent/feature-event-operations.md) and [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md).

## 2026-10-29 — Event identity for applications and documents

- Added canonical event links to applications, public submission receipts, documents, signatures, admin teams, important dates and event-specific broadcasts. Parent-child composite constraints preserve tenant/event ownership; application uniqueness now distinguishes canonical events while preserving legacy year-only rows.
- Kept legacy year values as provenance and left existing consumers, backfill and runtime cutover for follow-up slices. See [canonical event operations](../intent/feature-event-operations.md) and [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md).

## 2026-10-29 — Canonical event participation schema

- Added per-event participation with independent registration and attendance intent, tenant/event/profile composite constraints, self/admin reads keyed to the browser session `sub`, and revoked direct browser writes. A profile may participate in several events without changing org membership or role.
- Added optional typed camp logistics for build/strike, tickets, transport, vehicle passes and container services. General nonprofit event participation does not require these details.
- Added contract, runtime RLS and multi-event isolation coverage. Historical backfill, registration actions/UI and consumer cutover remain follow-up work.

## 2026-10-28 — Canonical event schema expansion

- Implemented the first [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md) expansion: org-owned events, explicit phases, same-org references, lifecycle/configuration contracts, admin metadata read policies and revoked browser writes. Existing annual workflows remain intact; participation/backfill/consumer UI are pending.
- Added real PostgreSQL constraint/session-policy tests, RLS snapshot entries and test-runner registration. Added a client-safe CASL registry subpath for shared validation and a specific root-runner alias so the package-root alias does not intercept it.
- Full database validation exposed stale SES array fixture binding and a rate-limit test expecting the retired finite-plan policy; corrected the tests without changing production policy (`playa-0i3qp.14`).

## 2026-10-28 — Canonical event domain and migration design

- Recorded [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md), the [event intent](../intent/feature-event-operations.md) and [decision index](../decisions/065-canonical-event-operations.md): an enduring camp can operate at Burning Man and regionals through separate org-owned events, using the same model as nonprofit events.
- Added a source-pinned [migration inventory](../../docs/plans/canonical-event-migration-inventory.md) covering 162 table declarations, 38 views, conservative consumer candidates and historical SQL references, plus a deterministic [sales-demo specification](../../docs/plans/canonical-event-demo-spec.md).
- Defined canonical field ownership, historical mapping/ambiguity handling, tenant/event authorization, phased writer cutover, public-client/job compatibility and recovery. Existing feature behavior is unchanged; this is accepted design with implementation pending. Beads `playa-0i3qp.1`.

## 2026-10-26 — Portal administrator member photos

Added a directory-photo replacement control to the live administrator member
detail page. Bound actions independently require full-admin access and scope the
target to the current camp. Signed storage transfer avoids the Server Action
body limit; saving preserves retained originals and supports save-only retry.
See [ADR-126](../../docs/decisions/126-portal-admin-member-photo-uploads.md). No original replacement, new cropper or provider activation.

## 2026-10-26 — Member-self original photo recropping

Added a strict actor/org-bound original-photo read and an injected shared editor
source loader. Wafflecamp and BRC use member-owned reads; URL-source recrops omit
original replacement bytes. URL lookup and image-download failures both support
fresh read retry with Save disabled until the current cropper is ready. ADR-125 records those retry rules.
Authenticated BRC rollout remains separately blocked on access/configuration.

## 2026-10-25 — Strict manual interview times and submission recovery

- Interpret manual interview input in the chosen timezone, independently of the organizer's browser, and reject nonexistent or repeated clock-change times. Duration remains elapsed time.
- Retain failed scheduling drafts with safe rejection feedback and prevent duplicate or disabled submissions. Pending controls and the portal's sibling actions share visible loading state.
- Use an imported Temporal implementation without patching browser globals; preserve public callback types and the existing form peer range. [ADR-124](../../docs/decisions/124-manual-interview-time-resolution.md) records the choice. No provider, calendar or rollout configuration is activated.

## 2026-10-25 — BRC rollout verification in progress

- Recorded the shared-workflow acceptance matrix and current deployment/rollback baseline. Public production pages and signed-out redirects are verified at mobile and desktop widths.
- Corrected the sign-in screen's nested primary-content landmark.
- A BRC-only CI run exposed missing shared-package build output before unit tests; build the selected camp's dependencies explicitly instead of relying on a core job or warm runner.
- Actual OAuth provider navigation exposed callback-registration drift: local metadata includes the club callback, but the authoritative provider does not. Authenticated stage and rollout remain open pending supported callback reconciliation and controlled account access.
- Added the missing public Supabase avatar-origin configuration for the existing project; a fresh deployment is required. No provider activation or domain-data writes were used for verification.

## 2026-10-25 — Durable BRC applications and read-only reconciliation

- Preserve original application answers and explicit principles consent; uncollected historical consent and birthdays remain unknown. Accepted submissions use private transactional receipts so matching retries recover the original application and camp year without repeating delivery.
- Add a guarded SheetDB comparison report that preserves duplicate candidates, unknown historical years, field differences and canonical applications missing a mirror. Sparse or null source cells remain explicitly unknown while valid neighboring rows are retained. SheetDB remains in use; no historical import or automatic repair is performed.
- Distinguish unknown optional-delivery outcomes from unconfigured destinations. Strip request data and known HTTP query, header and body metadata at BRC Sentry's final error and transaction hooks; retain bounded diagnostics without automatic form bodies, credentials or receipt keys. New-lead conversions require an explicitly fresh receipt, so replayed and legacy responses cannot count as another application.
- Disable unusable persisted Turbopack build cache on Vercel for Wafflecamp, retaining type checks and existing resource limits. [ADR-123](../../docs/decisions/123-brc-application-receipts-and-reconciliation.md) records the receipt and reconciliation contract.

## 2026-10-23 — BRC current-auth integration foundation

- Replaced BRC’s retired custom-IdP sign-in/exchange with server PKCE through PlayaOS’s current OAuth facade, purpose-separated encrypted/chunked cookies, current-token refresh propagation and same-origin local logout.
- BRC role/profile identity comes from the member-bound API rather than JWT subject or unverified claims; guards expose a per-request member client. Member/admin workflow wiring and production configuration verification remain Beads `playa-j7g.3`–`.6`, not claimed live.
- Added an isolated BRC test runner and CI step, regression tests for identity, callback state, cookies, refresh, role gates and logout, and [ADR-121](../../docs/decisions/121-brc-current-oauth-and-member-identity.md). Read-only production prerequisites and route inventory are recorded in the app plan.

## 2026-10-22 — Camp website workspace consolidation (playa-17o)

- Imported pinned Wafflecamp and BRC source snapshots with provenance manifests, scoped guides and independent app configurations.
- Shared public API/UI packages resolve from the workspace; tenant authorization boundaries and branded routes remain unchanged. Table development peers and a generic marketing-data wrapper are aligned with current dependencies.
- Camp-only PRs select their own checks; shared and unknown paths conservatively verify all consumers.
- BRC browser error reporting uses the current Next.js instrumentation entrypoint; unsupported standalone Docker advertising is removed from Wafflecamp.
- ADR-120 records preservation, validation and reversible deployment migration. Production project changes require verified previews; import alone does not complete deployment migration.

## 2026-10-22 — Complete Burning Man MCP coverage (playa-3lg)

- Added official mutant-vehicle discovery (2026+), typed UID detail reads for all four resource types, art filters and public metadata.
- All four lists expose bounded pagination, totals, nextOffset and structured freshness; contact fields remain excluded.
- Reader accepts documented nullable event fields; details validate identity and share existing cache limits.
- Deep Research includes official camps and vehicles, preserves year identity and independent-source failures, and fairly interleaves six sources.
- Statistics preserve event results when optional resources fail; unavailable totals are null with explicit status and partial-result warnings.
- External API reads now declare open-world annotations. ADR-119 records the expanded contract; no background sync or database changes.

## 2026-10-21 — Member payment overview

- Added an authenticated own-member overview for connected camp websites: active-year dues, payment history and donation configuration.
- Identity is derived from the verified member token; all reads are scoped to the camp. Responses are not cached.

## 2026-10-20 — Configurable receiving and sending adapters

- Camps can independently select SES/Resend receiving and forwarding integrations.
- Provider adapters normalize authenticated replies into one conversation workflow.
- Durable forwarding pins the sender; uncertain non-idempotent sends require reconciliation.
- Explicit Resend sender configuration bypasses global queued credentials and persists on retries.
- Permanent adapter content errors retain their status after receipt rollback instead of becoming transient failures.
- Reply ingestion survives unavailable forwarding credentials; transient preparation failures back off without discarding conversations. Duplicate receipts do not fetch provider content again.
- Retry records retain Reply-To; additive schema migration must precede consumer rollout.
- Receiving configuration and new forwarding schedule remain opt-in; no production activation implied.

## 2026-10-19 — Isolate applicant reply credentials

- Receiving and keyed reply forwarding can share a dedicated credential without rerouting ordinary queued mail away from its existing provider. Explicitly blank reply credentials and reply payloads without stable keys fail closed.
- [Communications](../intent/feature-communications.md), [the reply decision](../decisions/053-inbound-application-replies.md), and [queue patterns](../knowledge/patterns/background-queue-work.md) document the boundary. Receiving remains disabled pending provider configuration and controlled mail acceptance.

## 2026-10-18 — Finish shared onboarding review

- Superseded progress reads no longer show retry errors; only the latest response can advance a gate. Both signing dialog layouts expose their visible heading as the accessible name.
- Only the current progress read keeps forms busy; active writes remain separately protected. Gate documents match the hosted portal’s e-signature-required policy.
- File-preview failures block signing until a successful retry; changing the document resets readiness.
- Added focused regressions; see the [shared onboarding pattern](../knowledge/patterns/api-owned-onboarding.md).

## 2026-10-18 — Select camp email event routing

- Direct SES sends and retries can select an existing configuration set without changing shared identity defaults. Invalid names fail before SDK initialization.
- [Communications](../intent/feature-communications.md) and [per-camp SES senders](../decisions/055-per-camp-ses-senders.md) record the behavior; activation remains a separate operational gate.

## 2026-10-14 — Preserve undecided packing progress on import

- Legacy undecided items retain a member-visible review reminder alongside any existing member notes. The supported status remains unchanged, and reruns do not duplicate annotations.
- [Camp logistics](../intent/feature-camp-logistics.md) and the [cutover decision](../decisions/044-waffles-cutover-open-decisions.md) document the behavior. Existing imported rows require a separately reviewed repair; this change does not overwrite them.

## 2026-10-13 — Preserve shared photo objects

- Cleanup compares replaced keys with both committed photo references, preserving a shared object when only one reference changes. Both replacement directions have regressions.
- Document the bounded preparation transaction’s connection tradeoff in ADR-112.

## 2026-10-13 — Bound broadcast snapshots and normalize dispatch config

- Limit custom audience reads to cap plus one and reject oversized submissions without truncating or queuing.
- Normalize surrounding spaces, tabs and line breaks on all dispatch URL/key reads.

## 2026-10-13 — Broadcast dispatch readiness

- Refuse custom submissions before any writes when dispatch is disabled or unconfigured. Preserve bounded preselected-segment sending.

## 2026-10-13 — Final cutover review corrections

- Dispatch the actual pgmq payload from the Edge entrypoint and validate the complete Deno worker entrypoint.
- Require a submitted draft to remain draft at update time; reject a zero-row update before setting pending.
- Refresh affected Supabase table/RPC definitions from the isolated migrated schema and model the preparation checks in Drizzle.
- Resolve static import-order findings in job regressions.

## 2026-10-13 — Broadcast migration lock safety

- Split check validation from nullable column creation, releasing the initial table lock before validation. Reuse the existing broadcast recipient index instead of adding a blocking index.

## 2026-10-13 — Reconcile queued provider acceptance

- Treat an existing provider broadcast reported as queued as accepted after an ambiguous send response, preserving the same provider identifier without sending again.

## 2026-10-13 — Native broadcast history accuracy

- Exclude pending audiences from Total Sent and show preparation state in compact native portal history rows. The same behavior is covered in the Waffles frontend.

## 2026-10-13 — Repeat application submission feedback

- Serialize draft saves under the same profile lock and reject submitted applications before any draft/contact writes; export the public photo payload type.
- Preserve the friendly duplicate-application response for pending members while locking the profile and validating new transitions before any writes.

## 2026-10-13 — Cutover workflow review corrections

- Referral lookups now use the caller transaction, avoiding another pool checkout while a profile lock is held. Corrected the portal copy dialog’s publication text.
- The public photo schema and client types now support original-only writes, require a usable avatar/original key, and preserve existing avatar-only/explicit-original-clear requests. Regenerated OpenAPI; six API input regressions and a client payload regression cover the contract.
- Recorded [nested pool checkouts](../knowledge/anti-patterns/global-client-inside-transaction.md) and updated the public API intent.

## 2026-10-13 — Validate application submissions before writes (PLA-1398)

- The member submission adapter locks the authenticated org-scoped profile, validates the transition before saving, and commits profile/application writes in one transaction. Caller-provided identities, status and roles remain outside the validated field allowlist. Invalid transitions return a safe validation response rather than partially saving data.
- Updated [Membership Lifecycle](../intent/feature-membership-lifecycle.md). Follows existing authorization, contract, and transaction conventions; no schema or architecture change.

## 2026-10-13 — Original member photos and reminders (PLA-1377)

- Members can upload an original image separately through a signed storage URL, preserving the current avatar under the existing profile lock. Storage metadata and member ownership are checked before committing; JPEG/PNG/WebP originals are limited to 15 MiB. The multipart profile-photo API also accepts an optional original with cleanup on update failure.
- Replaced the full-size reminder no-op with the existing weekly claim/send mechanism, scoped to active attending members with an avatar and no original. Reminder settings remain opt-in; no jobs were armed or messages sent.
- Updated [Membership Lifecycle](../intent/feature-membership-lifecycle.md) and [Communications](../intent/feature-communications.md), following [cutover compatibility](../decisions/042-waffles-cutover-compatibility.md).

## 2026-10-13 — Safe portal shift-day copies (PLA-1378)

- Portal copies now use the shared org-scoped, locked operation rather than inserting duplicate shifts. The dialog reads the server result envelope for copied/skipped and cleared counts and preserves immediate publication in the portal. The API/Waffles operation remains draft-by-default; the portal has no publish control.
- Updated [Shifts and Labor](../intent/feature-shifts-and-labor.md); follows the existing [domain logic pattern](../knowledge/patterns/domain-logic-in-portal-data.md). No new architecture or schema choice.
- Regression tests fail against the old adapter. The affected shift/API suite and all three dialog regressions pass; the final full suite passed 11,138 tests.

## 2026-10-13 — Durable custom-audience broadcasts (PLA-1376)

- Queue filtered audience preparation atomically with a recipient snapshot.
- Resume bounded contact preparation and reconcile ambiguous provider sends without automatic resending.
- Expose queued/progress/error state; existing broadcasts remain outside the worker.
- Document [ADR-112](../../docs/decisions/112-durable-broadcast-preparation.md). The queue cron entry is registered disabled; no jobs or credential values are activated.

## 2026-10-12 — Restore docs-only CI detection (PLA-1419)

- Replaced the CI gate’s missing host `gh`/`jq` dependencies with GitHub’s bundled API client. Markdown/docs-only PRs still report successful required checks without heavy work; mixed changes, pushes, renames from code, empty/malformed results, API failures and the 3,000-file boundary run full CI.
- Updated [ADR-056](../../docs/decisions/056-ci-skip-docs-only-prs.md) and [decision 032](../decisions/032-ci-docs-only-gate.md). Feature intents are unchanged because this repairs build infrastructure without changing product behavior.

## 2026-10-11 — Mobile API review corrections

- Clarified the directory mode's intentional member-token requirement in route documentation. Regenerated the tracked OpenAPI contract for all consolidated mobile endpoints to satisfy the CI drift check. Authorization remains unchanged under ADR 106.

## 2026-10-11 — Native member dashboard contract

- Added a verified self-only briefing using the configured camp year, scoped financial/assignment reads, completed signatures and explicit independent failures. Missing amounts remain unknown; no readiness policy or schema migration changed.
- [ADR 108](../../docs/decisions/108-mobile-member-dashboard.md) and [decision 049](../decisions/049-mobile-member-dashboard.md) document the companion bridge and native adoption order. Deployment and device acceptance remain pending.
- Verification: API/data suites passed 4,621 tests (8 skipped); 19 focused aggregate/authorization regressions passed. API and portal-data typechecks, changed-source Biome, API production build and changed-document links passed.

## 2026-10-09 — Mobile member attendance history (WAF-380)

- Add history-only and combined profile/history updates to the authenticated self-profile contract. Scoped member locking and the existing transaction protect replacements; attendance flags preserve travel/ticket records and future planning rows.
- Membership lifecycle and public API intents now require nondestructive personal history saves. [ADR-105](../../docs/decisions/105-member-attendance-history-replacement.md) and [index 046](../decisions/046-member-attendance-history.md) record validation and annual-field precedence. Multi-tenancy intent is unchanged: every operation remains bound to the authenticated member and organization. No schema migration or production activation occurs.

## 2026-10-09 — Export year gate, atomic exhausted queue handoff and document bucket repair

- Deletion records `auth_pending` when cleanup commits; the Auth-user delete trigger finalizes that marker atomically, including lost responses and later commits. Webhook logs use no-store responses.
- The shared Google Sheets sync requires a real active camp-year row before constructing or clearing tabs; direct API requests return an actionable setup error instead of falling back to the server calendar year.
- Move exhausted messages through a service-only database transaction that locks the source, respects an active replay dispatch lease, releases the matching replay claim, inserts one DLQ copy, and deletes the source together. Apply the RPC migration before deploying the queue consumer that calls it.
- Failed checkpoint publication removes unpublished temporary bytes while preserving the destination.
- Storage imports assign the supported document, video, and photo MIME types using case-insensitive extensions, so repaired bucket restrictions accept supported legacy objects.
- Repair existing documents buckets to private access and supported MIME types while preserving unrestricted NULL settings, larger size limits, and custom MIME types. Runtime database regressions cover retries, failed DLQ inserts, privileges, and existing bucket settings.

## 2026-10-08 — Consolidated final Waffles web cutover

One implementation branch per repo consolidates browser facade swaps, verified portal destinations,
account-global organizer/imports, resumable checksum-verified storage, visible-page polling and
seven-tab Vault-backed export. Member-safe org configuration supplies the active camp year.
Webhook commands claim immutable replay versions; camp-account remediation protects global
identities and dependent history. [ADR-103](../../docs/decisions/103-waffles-cutover-open-decisions.md)
records the accepted polling/retained-mobile amendment. [ADR-104](../../docs/decisions/104-global-self-service-account-deletion.md)
and [index 045](../decisions/045-global-account-deletion.md) record auth-owned global deletion retries,
anonymized financial/history anchors and stale-session guards. Authentication, multi-tenancy,
logistics, communications, reporting and public API intents now describe the implementation.

Code checks and local runtime RLS are distinct from live acceptance: two snapshots, identity and
storage reconciliation, Google/provider ownership, real seven-tab rehearsal, installed mobile API
host and notice delivery remain evidenced by the [runbook](../../docs/runbooks/waffles-final-cutover-readiness.md).
Production flag flip, 72-hour observation and legacy decommission are not claimed complete.

Production migration preflight exposed a stranded API-key timestamp update. Personal-key
verification now awaits that best-effort write before returning, so serverless request completion
cannot freeze it while holding a database lock; write failures still preserve valid authentication.
The regression holds the update open and verifies authentication does not return prematurely.

## 2026-10-08 — Waffles cutover open decisions D1, D4, D5, D6 ([ADR-103](../../docs/decisions/103-waffles-cutover-open-decisions.md), index [044](../decisions/044-waffles-cutover-open-decisions.md))

No import behaviour change; readiness guidance now matches the approved bin metadata losses and year-global visibility. Communications and Reporting intent backlinks, decision status metadata, and the coverage audit now point to the accepted disposition; monitoring scope distinguishes personal interviewer tokens from the camp connection.

- **Rule.** After the flip, no waffles-admin path touches the legacy database. Each feature is swapped, linked out to the portal, or hidden, and a guard test enforces it (PLA-1388).
- **D1.** Waffles packing bins become containers and placements on `/api/v1` (PLA-1387). Container visibility becomes account-global across years, including empty bins; placements retain their source year. The adapter, import and organizer swap are required before the flip.
- **D4.** No Google token import; admins and interviewers reconnect and the interviewer-token health cron is armed and verified before the flip (PLA-1389/PLA-1216). The camp-calendar token refreshes on demand and is verified separately.
- **D5.** The Google Contacts sync on approval is wanted but deferred past the flip (PLA-1390).
- **D6.** A disposition table covers every feature that has no endpoint.

## 2026-10-08 — Crash-screen feedback review fixes

The global crash screen loads its own CSS and fixes the report button inside the viewport. It offers reporting only when the SDK has an enabled DSN and the existing browser filter accepts the exception, and clears stale report IDs when the error changes. Reporting and Audit intent now records member bug/crash reporting. Existing Sentry instrumentation decision is unchanged. MemberNav tests keep the real navigation and drawer implementations while avoiding unrelated UI-kit imports that caused cold-import setup timeouts.

## 2026-10-08 — Sentry User Feedback in the portal; Userback removed

- **Behaviour.** The portal shows Sentry's User Feedback widget (floating "Report a Bug" button) and, on an uncaught error, a "Report this problem" button that opens Sentry's crash-report dialog linked to the captured event (`apps/portal/src/app/global-error.tsx`). Name and email are typed by the reporter, not prefilled, because the client keeps `dataCollection.userInfo: false` (PLA-1051).
- **Fix.** The portal's browser Sentry init lived in `sentry.client.config.ts`, which `@sentry/nextjs` only injects under webpack. Next 16 builds with Turbopack, so portal client-side errors, replays and traces were not reported. It moved to `apps/portal/src/instrumentation-client.ts`.
- **Removed.** The unused root `src/components/userback-provider.tsx` and the `@userback/widget` dependency.

## 2026-10-08 — OAuth endpoints on `auth.playaos.app` (ADR-102 amendment)

- **Behaviour.** `apps/auth` serves `GET /oauth/authorize` (302 to Supabase), `POST /oauth/token` and `POST /oauth/logout` (server-side forwards with the publishable `apikey`, body never logged). External OAuth clients such as waffles-admin no longer need the Supabase project URL. Tokens are unchanged.
- **Decision.** [ADR-102](../../docs/decisions/102-waffles-playaos-oauth-sign-in.md) amendment 2026-10-08; index [043](../decisions/043-waffles-playaos-oauth-sign-in.md). waffles-admin reads the auth origin from its existing SDK env `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL` instead of a Supabase URL.
- **Feature intent.** [Authentication](../intent/feature-authentication.md): the cross-domain sign-in criterion now names the `auth.playaos.app` endpoints.

## 2026-10-07 — memberAuth rejects tokens from unregistered OAuth clients (PLA-1381)

First flip prerequisite from [ADR-102](../../docs/decisions/102-waffles-playaos-oauth-sign-in.md) (change 3), index [043](../decisions/043-waffles-playaos-oauth-sign-in.md).

- **Behaviour.** When an `X-PlayaOS-Member-Token` carries `client_id`, `memberAuth` now requires a non-revoked `oauth_clients` row (matched on `client_id` or `supabase_client_id`) whose `org_id` is the API key's org. Otherwise it returns 403 before resolving the profile. A non-string `client_id` also fails closed. Tokens without `client_id` (plain sessions) work as before.
- **Why a DB lookup.** It does not depend on `custom_access_token_hook` injecting `org_id`, so it holds whether or not the hook is enabled in production.
- **Feature intent.** [Public API and embeds](../intent/feature-public-api-and-embeds.md) gains the criterion (done).
- **Deploy note.** The waffles-admin confidential client must be provisioned in `oauth_clients` with the Waffles `org_id` before D8 tokens are sent (ADR-102 prerequisite 2).
- **Review follow-up.** ADR-102 consistently uses the deployed OAuth environment names. MemberNav tests retain the real navigation implementation while avoiding unrelated UI-kit imports that caused cold-import setup timeouts during verification.

## 2026-10-07 — D8: waffles-admin sign-in through PlayaOS OAuth

Decided how a waffles-admin session reaches PlayaOS once `PLAYAOS_BACKEND=playaos` (D8, [ADR-102](../../docs/decisions/102-waffles-playaos-oauth-sign-in.md), index [043](../decisions/043-waffles-playaos-oauth-sign-in.md)). Docs only; no behaviour change yet.

- **Decision.** `wafflecamp.com` cannot read the `.playaos.app` session cookie. So waffles-admin becomes a confidential OAuth 2.1 client of PlayaOS's existing Supabase OAuth server, using authorization code plus PKCE. Consent is on `auth.playaos.app`, and the tokens are held in a waffles-admin httpOnly cookie. Under `playaos`, `getMemberToken()` returns the PlayaOS access token.
- **Feature intent.** [Authentication](../intent/feature-authentication.md) gains the cross-domain first-party sign-in criterion (open). [Public API and embeds](../intent/feature-public-api-and-embeds.md) links the decision.
- **New flip prerequisites.** These are listed in ADR-102:
  - the API must reject tokens from unexpected OAuth clients;
  - mobile and bearer-token routes need a separate design;
  - migrated members need notice of the emailed-code first sign-in and the one-time consent screen.

## 2026-10-07 — Waffles cutover API (PR A fix pass)

These fixes land on `feat/waffles-cutover-api` before publishing `@playaos/api-client` 0.55.0. They are recorded in [ADR-101 notes](../../docs/decisions/101-waffles-cutover-compatibility.md#notes-2026-10-07-cutover-api-fix-pass), [ADR-051](../../docs/decisions/051-email-retry-resend.md) and [ADR-053](../../docs/decisions/053-encrypt-integration-credentials-at-rest-vault.md).

- **Calendar feed tokens.** Interviewer feed tokens moved off `profiles` into the deny-all `profile_calendar_feed_tokens` table, so camp members can no longer read or set them. The feed also requires the token holder to be an active admin.
- **Migration order.** The 9 cutover migrations were renamed to `20261007130000`–`130008` so they apply after `20261007120000`. They now set lock and statement timeouts, use guarded `ADD`s, and validate the documents check constraint as a `NOT VALID` → `VALIDATE` pair. `refund_events.linked_by` and `payment_id` are `ON DELETE SET NULL`.
- **Import mapping.** The import now covers 48 seeded tables across 50 target types. New since the last count: synthesized scholarship `discount_codes` links, `refund_events` (deduplicated by refund id, conflict-skipped against webhook rows) and `availability_overrides`.
- **Base-dues tier.** `fee_tiers.name` `base` is renamed to `base_dues`. The base-dues Givebutter selection resolves through the `fee_tiers` id-map for an operator-entered camp year, and a mapping conflict fails the table instead of being ignored.
- **Email.** `email_retries` is the single retry system. The admin delivery tab reads it, and every non-immediate `sendEmail` failure is recorded there. Migrated failed/queued `email_logs` import as the terminal `legacy_failed`/`legacy_unsent`.
- **Contact sync.** `POST /email/contacts/sync` now syncs one camp's members and 6 segments through its own Resend client, within a 45s budget.
- **Invitation delivery.** A definite send failure releases the invitation claim, and `POST /email/delivery/applications/{applicationId}/release` releases stuck claims. Invite and rebook no longer hold a row lock across the Resend or booking-token calls.
- **Scholarships.** Givebutter calls now run before the row lock, and conflicting changes are rechecked under it. Deleting a scholarship deactivates the code, deletes the local row, and only then deletes the Givebutter code or queues its cleanup (`get_givebutter_api_key` RPC, `service_role` only). A failed cleanup enqueue never masks the original error.
- **Member operations.** The attendance and bike-interest operations default to the active camp year. An FK-coverage test fails when a new profile FK is missing from `deleteCampProfile`.
- **Givebutter jobs.** Added `givebutter-catalog-sync` and `givebutter-tier-drift-check` to the services/api job registry, with unarmed invokers `cron_givebutter_catalog_sync()` / `cron_givebutter_tier_drift_check()` (migration `20261007130010`). Arm them (`0 3 * * *`, `0 13 * * *`) or run the sync by hand before the flip.
- **PlayaOS on `base_dues`.** Migration `20261007130009` renames existing `base` fee tiers to `base_dues` (skipping an org-year that already has one, with a NOTICE) and redefines `dues_summary` on it. `resolveTierDues` and `selectFeeTierName` look up `base_dues`; the member-facing tier key (`profiles.selected_dues_tier`, widget keys) stays `base` and is translated at the pay-dues boundary.
- **Calendar feed token import.** The seeded plan copies each Waffles `profiles.calendar_feed_token` into `profile_calendar_feed_tokens` (skipping null and malformed tokens, deduping on the unique token), so existing subscriptions keep resolving.
- **Interview invite reply-to.** The portal's manual-scheduling invite builds its reply-to with `applicationReplyAddress()`, so an unset `RESEND_INBOUND_DOMAIN` omits the header instead of sending `reply-<id>@`.
- **Open before the flag flip.** The operator steps in the [Phase 3 runbook](../../docs/plans/waffles-phase-3-migration-plan.md#cutover-operator-steps-api-pr): connect Givebutter, reconcile any existing base_dues tier mapping, enter both source camp years in map-fields, check the snapshot for colliding promo codes, and arm or run the catalog jobs.

## 2026-10-07 — Waffles migration readiness

- Migration inspection now names unmapped/disabled email suppression and personal packing sources, including unknown counts. Partial rehearsals remain possible.
- Reconciled [Phase 3 readiness](../../docs/plans/waffles-phase-3-migration-plan.md) against 44 supported target types and 43 seeded mappings. Recorded suppression uniqueness and global packing ownership mismatches rather than silently discarding source data.
- Updated [multi-tenancy intent](../intent/feature-multi-tenancy.md). No production migration or schema change performed.

## 2026-10-06 — Admin packing writes on `/api/v1`

- Added admin-only category create/update/delete and camp-item delete-by-slug routes. Existing slug-based `PUT /packing/camp-items` handles item create/update.
- Standalone item deletion removes org members' status and placement tracking across years; deleting a template override preserves tracking for its curated base item.
- Added `@playaos/api-client` 0.54.0 wrappers and endpoint docs. Enables Waffles packing admin write cutover; direct Supabase writes remain a shutdown blocker until consumer migration lands.

## 2026-10-06 — Admin packing projection for Waffles cutover

- Extended admin-only `GET /packing/camp-items` with empty categories, per-item member usage counts, and requested camp year.
- Counts use canonical `packing_item_status` rows joined through org-scoped profiles; no legacy packing table dependency introduced.
- Added `@playaos/api-client` 0.53.0 admin packing types/query. Waffles read cutover follows; packing writes remain a Supabase-shutdown blocker.
- Camp Logistics intent updated; API extension follows ADR-071 composition, ADR-087 authenticated API boundary, and ADR-095 Waffles facade.

## 2026-10-06 — Admin shelter projection for Waffles cutover

- Added admin-only `GET /shelters/admin` projection for shelter table and placement-map reads; tenant-scoped owner and assignment joins; cursor pagination.
- Added typed `shelters.adminList` API-client method. Waffles facade migration follows separately; shelter writes remain on its Supabase path until moved to `/api/v1`.
- Linked Camp Logistics intent to the existing Waffles facade decision; no user-facing logistics behavior changed in this API addition.

## [Waffles admin shifts API parity] - 2026-10-06

Added admin-only `GET /shifts/admin` with paginated planner fields: notes, shift duration,
assignment flags, member display names, and dietary restrictions, plus `GET /shifts/types` so
unassigned shift types remain selectable. Signup rows preserve canceled/waitlisted timestamps; both
planner types are exported from the client package root. Requires `shifts:read`,
`members:read`, and an admin member token. Signup/profile joins explicitly scope by organization.
`@playaos/api-client` gains `shifts.adminList` and bumps to **0.51.0**. Waffles read cutover
and legacy-Supabase write removal remain follow-up work.

## [Ticket admin API projection hardened] - 2026-10-06

Tickets API follow-up: admin ticket rows now join profile identity only when both profile ID
and organization match, preventing privileged reads from exposing cross-camp names or emails when
membership data is inconsistent. The portal vehicle-pass status editor recognizes `not_needed`,
so API-backed values remain editable instead of being reset as invalid. Added query-scope and
status-write regression tests.

## [Waffles admin tickets API parity] - 2026-10-06

Added admin-only `GET /tickets/admin`, joining camp-year ticket and vehicle-pass fields with member name/email.
It requires `tickets:read`, `vehicle-passes:read`, `members:read`, and an admin member token. Preserved Waffles'
`not_needed` status and added nullable `vehicle_pass_confirmation` storage; vehicle-pass PATCH can now update both.
`@playaos/api-client` gains `tickets.adminList` and bumps to **0.50.0**. Waffles page/actions still need facade
cutover before its Supabase database can be retired.

## [Public API: meeting createdAt + newest-first order] - 2026-10-05

PLA-1355. `GET /meetings` ordered by `[year, id]` (random uuid → arbitrary within a year) and omitted
`createdAt`, while the camp meetings page orders by `created_at desc` and the playa-os portal loader
already used `desc(meetings.createdAt)`. `listMeetings` now orders by `[desc(createdAt), desc(id)]` and
`MeetingSchema` carries `createdAt`. `@playaos/api-client`'s `Meeting` gains it, bumping to **0.45.0**;
`apps/docs/openapi.json` is regenerated.

## [Waffles tags API read support] - 2026-10-05

Added `memberCount` to `GET /api/v1/tags` and admin-only bulk
`GET /api/v1/tags/assignments`. Assignment rows include member ID, tag ID, and
tag display fields; access requires `members:read`, a member token, and
admin/super_admin. Both queries scope assignments and joins by `orgId`, enabling
the Waffles member-tags page to move reads behind the facade.

## [Public API: meeting date-option RSVPs] - 2026-10-05

PLA-1354. The camp meetings page renders each date option's RSVP roster (name + count), but the v1
`GET /meetings` + `/meetings/{id}` omitted RSVPs. `MeetingDateOptionSchema` now carries
`rsvps: [{ id, userId, user: { id, name } | null }]`, joined from the existing
`meetingDateOptions.meetingRsvps` → `profile` relation. `@playaos/api-client` gains `MeetingRsvp` and the
`rsvps` array on `MeetingDateOption`, bumping to **0.44.0**; `apps/docs/openapi.json` is regenerated.

## [Public API: bookkeeping camp years + export preview] - 2026-10-05

PLA-1345. The bookkeeping pages read directly: `active-year` needs every `camp_years` row with per-year member
and important-date counts; `exports` needs three preview counts. Added `GET /bookkeeping/years`
(`listCampYearsWithCounts`) and `GET /bookkeeping/export-preview?year=` (`getExportPreviewCounts` +
`getOperationalCampYear`). `@playaos/api-client` gains a `bookkeeping` namespace and the matching types,
bumping to **0.43.0**; `apps/docs/openapi.json` is regenerated. (`/admin/export` is just a redirect — no read.)

## [Public API: reports build/strike + dues login flag] - 2026-10-05

PLA-1343. The camp reports pages read per-report, not the `/reports/dashboard` rollup. Two gaps:
`/admin/reports/build-strike` needed its own read, and `/admin/reports/engagement` filters on
`has_logged_in`, absent from playa-os's `member_dues_status`. A migration adds a SECURITY DEFINER
`has_user_logged_in(uid)` (matching `get_auth_metadata`) and appends `has_logged_in` to the view;
`GET /admin/dues/status` now carries it. A new `GET /reports/build-strike?year=` returns the
build/strike members with their profile and application answers. `@playaos/api-client` gains a
`reports` namespace (`dashboard`/`buildStrike`) + `DashboardMetrics`/`BuildStrikeReportRow`,
bumping to **0.42.0**. `/admin/reports/readiness` stays on the gates domain (portal-only).

## [Public API: logistics breakdowns] - 2026-10-05

PLA-1342. The camp logistics dashboard renders three breakdown views — `rv_amperage_totals`,
`shelter_type_distribution`, `tshirt_size_totals` — that `/api/v1` didn't serve (the summary and
headcount endpoints already existed). A new `GET /logistics/breakdowns` bundles all three
(`{ rvAmperage, shelterTypes, tshirtSizes }`), backed by the existing `getRvAmperageTotals` /
`getShelterTypeDistribution` helpers plus a new `getTshirtSizeTotals`. `@playaos/api-client` gains
a `logistics` namespace (`summary`/`headcount`/`unsureDates`/`breakdowns`) and the matching types,
bumping to **0.41.0**; `apps/docs/openapi.json` is regenerated. The waffles shelter-slot-limits
editor stays on Supabase — playa-os has no equivalent `camp_settings` setting.

## [Public API: onboarding checklist parity] - 2026-10-05

PLA-1340. The camp member checklist couldn't swap onto `/api/v1`: playa-os dropped the waffles
`checklist_items.priority` (`must|nice|optional|na`) in the port, and `member_custom_checklist_items`
had no read endpoint. A forward migration adds the nullable `priority` column (check-constrained;
NULL means `nice`); `listChecklistItems` now returns it and `GET /onboarding/checklist` exposes it.
A new member-scoped `GET /onboarding/custom-items` (`onboarding:read` + member token) serves the
member's own custom items. `@playaos/api-client` gains `OnboardingChecklistItem` /
`OnboardingChecklistCategory` / `MemberCustomChecklistItem` and `onboarding.checklist` / `.progress` /
`.customItems`, bumping to **0.40.0**; `apps/docs/openapi.json` is regenerated. The playa-os portal
checklist page still omits priority — that's a separate portal-parity task.

## [Public API: email-log recipient name] - 2026-10-05

PLA-1338. The camp admin audit page's email timeline renders the recipient's name, which the v1
`GET /audit/email-logs` didn't return. `listEmailLogs` now joins the existing `emailLogs.profile`
relation and the route flattens it into `userName` on the `EmailLog` projection. `@playaos/api-client`
gains `EmailLog` / `WebhookLog` types and an `audit.emailLogs` / `audit.webhookLogs` client surface
(the endpoints already existed), bumping to **0.39.0**; `apps/docs/openapi.json` is regenerated.

## [Public API: admin dues views] - 2026-10-05

PLA-1336. The camp admin dues page reads two Supabase views (`member_dues_status`,
`dues_summary`) and a dues-type payors join, none of which `/api/v1` served — the existing `GET /dues`
is the `user_payment_status` projection, a different shape. Three admin-only reads now wrap the same
views/queries the playa-os portal `/admin/dues` page already uses:
`GET /admin/dues/status`, `GET /admin/dues/summary`, and `GET /admin/dues/payors?duesType=&year=`
(`dues:read` + member token). The first two default to the org's active camp year. `@playaos/api-client`
gains `admin.dues.status` / `.summary` / `.payors` and bumps to **0.38.0**; `apps/docs/openapi.json`
is regenerated.

## [Portal application wizard polish] - 2026-10-05

Aligned the hosted application wizard with the active portal theme, improved page and form
hierarchy, made choices and focus states clearer, and exposed step progress to assistive technology.
The application flow, questions, and product copy are unchanged; membership lifecycle intent remains
unchanged because this is a presentation and accessibility refinement.

## [Marketing feature inventory and FAQ] - 2026-10-05

Expanded `/features` with a scannable inventory spanning camp operations, burner tools, AI, and
developer integrations, and added `/faq` for scope and buyer questions. The FAQ distinguishes camp
dues collected through Givebutter from peer-to-peer expense splitting, and states clearly that
PlayaOS does not include general-purpose group chat or Kanban boards. Added the FAQ to the footer,
sitemap, and `llms.txt`. Feature intents are unchanged because this documents existing product
scope and its current boundaries; no capability changed.

## [Public API: admin application detail fields] - 2026-10-05

PLA-1332. The camp admin application **detail** page couldn't swap onto `/api/v1`: the admin detail
(`presentApplicationAdmin`) carried neither the applicant's `birthday` nor the application's
`socials`, `interviewerNotes`, or `interviewRedFlags`. The admin projection and
`ApplicationAdminSchema` now carry all four (`birthday` joined off the applicant profile; notes and
red flags default to `[]`), and `getApplicationById` selects the profile birthday. The
member-scoped `presentApplication` still emits none of them. `@playaos/api-client` gains the fields
and bumps to **0.37.0**; `apps/docs/openapi.json` is regenerated.

## [Marketing search positioning] - 2026-10-05

Made the homepage and `/features` page identify PlayaOS as free camp management software for
Burning Man theme camps, with rosters, applications, dues, shelter, shifts, and kitchen operations
named up front. Moved the existing camp workflow section directly below the homepage hero and
aligned the homepage metadata, `Organization` description, and `llms.txt`. Burner tools and
developer access remain available as secondary paths. Feature intents are unchanged: this clarifies
the existing product, without adding capability.

## [Public API: application capacity on /api/v1] - 2026-10-05

PLA-1328. The camp admin applications page renders a capacity badge from `checkCapacity()`, which
had no v1 surface — so the applications list could swap but the badge could not. Admin-only
`GET /admin/applications/capacity` (`applications:read` + member token) returns
`{ current, limit, atCapacity }` for an explicit `?year=` or the org's active camp year (not the
server clock, per AGENTS), wrapping the existing `getApplicationCapacityForOrg` primitive that
also backs the approval-time capacity gate. `@playaos/api-client` gains
`admin.applications.capacity`; this bumps the package to **0.36.0** and regenerates
`apps/docs/openapi.json`.

## [Public API: admin applications list with phone + referrer] - 2026-10-04

PLA-1322. The camp admin applications list could not swap onto v1: `GET /applications` is
member-safe, so it carried neither the applicant `phone` nor the referrer's name, and the admin
page renders its own `referred_by`/`profile` joins. A new admin-only `GET /admin/applications`
(`applications:read` + member token) returns the same `presentApplicationAdmin` shape the detail
endpoint uses — now with `phone` and `referrer: { id, name } | null` alongside the PLA-1269
metadata — and serves the legacy list's `status`/`year`/`virginBurner`/`hasReferral` filters plus
`q` (case-insensitive applicant name/email search, wired into the previously-unused
`ApplicationFilters.search`). The member-scoped `GET /applications` stays member-safe. This change
bumps `@playaos/api-client` to **0.35.0** and regenerates `apps/docs/openapi.json`.

## [Public API: multi-value role/status filters on GET /members] - 2026-10-04

PLA-1189. `GET /members` gains `roles` and `statuses` (comma-separated) alongside the single-value
`role`/`status`. The camp admin members table's "all" filter means roles `admin,member` and statuses
`active,inactive` (applicants and pending members are excluded, they have their own page) — that was
not expressible over v1 with one role. `listProfiles` gained `roles`/`statuses` multi-value
predicates, and `@playaos/api-client`'s `members.list` params take the comma-separated strings. This
change bumps the package to **0.34.0**; `apps/docs/openapi.json` is regenerated.

## [Public API: 747-alumni flag on the member summary] - 2026-10-04

PLA-1189. `GET /members` summaries now carry `is747Alumni` (from `profiles.is_747_alumni`), the
display-safe flag the camp directory renders as its 747 badge. It sits on the summary for every
caller — unlike `isTestAccount`, it is not sensitive. `Member` in `@playaos/api-client` gains the
field, and this change bumps the package to **0.33.0** so it actually publishes (the publish
workflow only ships a bumped version); `apps/docs/openapi.json` is regenerated.

## [Marketing homepage visual refresh] - 2026-10-04

Reframed the homepage as alternating audience and product stories, replacing the centered hero and
repeated card grids with open feature and tool lists. Kept the existing Dusk layout, fonts, primary
links, and product claims while shifting marketing colors toward the coral and orange from the
shared app mark. The homepage keeps the compact menu through tablet widths to prevent the shared
desktop navigation from overflowing. The shared coral P mark from `/icon-512.png` now appears in the
marketing header, footer, and home hero. Feature intents remain unchanged because this update
changes presentation only.

## [Stable portal realtime inputs] - 2026-10-04

Fixed portal navigation getting stuck during member/admin client transitions. Realtime notification,
payment, and check-in listeners now pass stable empty arrays to `useRealtimeTable`; inline arrays
were being copied into state on every render and caused a React update loop. Documented the stable
`initialData` requirement in the [Realtime Updates pattern](../knowledge/patterns/realtime-updates.md)
and added the related [anti-pattern](../knowledge/anti-patterns/inline-initial-data-for-realtime-hooks.md).

## [Public API: GET /members offset pagination + admin list filters] - 2026-10-04

PLA-1312 (gap 2). `GET /members` now serves the camp admin members table's list contract alongside
cursor pagination: a raw `offset` query param (mutually exclusive with `cursor` — both together is a
400), a `total` in the response envelope, plus `q` (name/email search), `sortBy`/`sortOrder`
(`name|email|role|status|createdAt`), and `attending=true|false` against the org's active camp year.
`listProfiles` gains the matching filters, and a new `countProfiles` shares the same WHERE through
`profileWhere` so the page and the total can never disagree. `@playaos/api-client`'s `members.list`
takes the new params and returns `MembersListResponse`; `apps/docs/openapi.json` is regenerated.

## [Public API: member list carries camp-year + shelter context] - 2026-10-04

PLA-1312 (gap 3). `GET /members` no longer returns bare profile rows. Each summary now carries
`directoryNameDisplay`, `yearsAttended`, and this year's `attendanceResponse`, resolved in one batch
per page by `getMemberListEnrichment` — org-scoped camp-year and shelter reads, with the year taken
from the org's active camp year, not the server clock (AGENTS). When the caller is an admin the
summary additionally includes `phone`, `adminRoles`, `invitedAt`, `shelterWizardDone` and
`shelterAssignmentStatus`: the columns the camp admin members table shows and the member-facing
directory deliberately omits. `Member` in `@playaos/api-client` gains the fields, and
`apps/docs/openapi.json` is regenerated.

## [Public API: admin projection on GET /members/{id}] - 2026-10-04

PLA-1312. `GET /members/{id}` gained an admin-only projection. When the caller holds an admin role the
response now includes the editable profile-row fields the camp admin member editor needs —
`referredByUserId`, `birthday`, `dietaryRestrictions`, `otherAllergies`, `hasEpipen`, `tshirtSize`,
`teamInterests`, `homeCity`, `directoryNameDisplay`, `isTestAccount`. A member caller, who can only
ever resolve their own id (`resolveMemberTarget`), keeps the curated `Member` shape. Deliberately
excluded from both: `calendarFeedToken`, `referralCode`, Expo push tokens and the
notification-preference blobs — response fields with no editor use are a leak surface. `Member` in
`@playaos/api-client` gains the fields as optional, and `apps/docs/openapi.json` is regenerated.

## [Dusk sidebar light mode] - 2026-10-04

Follow-up to the design pass. The dusk sidebar was unconditionally dark, so a camp in
light mode got a dark rail regardless. The chrome now follows the theme via semantic
`--sidebar-*` tokens in `apps/portal/src/app/globals.css`: a warm dust surface (alkali →
sand) with night text and the burnt active pill in light mode, and the dust-dusk night
with alkali text in dark mode (`.dark .playa-app`, set on `<html>` by `theme-utils.ts`).
The camp logo (own tan background) stays legible on both. Guard:
`apps/portal/src/__tests__/sidebar-theme-modes.test.ts`.

## [Portal/platform design pass: identity, rails, settings, onboarding] - 2026-10-04

Applied the five fixes from the `impeccable` critique of the portal + platform settings.

- **Brand identity (P1):** the app shells read as generic DaisyUI — the marketing "dusk" world never
  reached them. The portal sidebar now carries the dusk surface (`.playa-app` scope in
  `apps/portal/src/app/globals.css`): dust-dusk gradient, alkali text, burnt active nav item, ember
  focus ring, branded `::selection`. Scoped to the portal root so `@playaos/ui` stays theme-neutral
  and the platform console is unaffected. Content keeps the "Black Rock" theme.
- **`side-tab` slop (P1):** 7 thick `border-l-4` accents (`arrival-departure-section.tsx` ×6,
  `admin/applications/page.tsx` ×1) replaced with quiet 1px rules / tinted panels. Guard:
  `apps/portal/src/__tests__/no-thick-border-rails.test.ts`.
- **Settings architectures (P2):** member settings was a link hub that duplicated the sidebar.
  Converted to the admin two-pane pattern (`member/settings/layout.tsx` + `member-settings-nav.tsx`),
  with `/member/settings` redirecting to the Account pane. Settings now teaches one mental model.
- **Platform `/settings` dead surface (P2):** the all-TODO global page was reachable from the
  platform nav but did nothing. Nav entry removed and the dead route deleted; per-org settings live at
  `/orgs/[orgId]/settings`.
- **Forced onboarding funnel (P2):** the gate shell gains a step indicator
  ("Step N of 5" + progress bar) so a member can see where they are in the sequence
  (`GateShellLayout` `step` prop, wired from `member/layout.tsx`).

## [Waffles migration: value_map for CHECK-constrained columns] - 2026-10-04

PLA-1307 follow-up. Execute failed for `important_dates` and `application_audit_logs` — 0 rows each.
Root cause: their source values fall outside the target CHECK constraints
(`important_dates_category_check`: Waffles also used `meeting`/`burn`; `application_audit_logs_action_check`:
Waffles logged lifecycle events like `application_started`/`interviewer_assigned`), which rejects the
whole table on a single bad row. Adds a `value_map` `ColumnMapping` that translates a source column's
discrete values onto the target's allowed set, with a fallback for unmapped non-null values
(a source null stays null). Applied to `important_dates.category` (`meeting`→`event`, `burn`→`other`) and
`application_audit_logs.action` (lifecycle events→`status_changed`). Verified against the live target:
both tables now insert cleanly (50 / 546 rows).

## [Waffles migration: bucket A camp data] - 2026-10-04

PLA-1307 follow-up. Adds the remaining camp content/ops tables the cutover needs (31 tables): packing
list categories/items, checklist categories/items, member tags + assignments, documents +
signatures, shift types/shifts/signups, interviewers + availability + bookings, booking links,
meetings + date options + RSVPs, scholarships, playa resources, SAP allocations/assignments/day
allocations, bike types/inventory/rentals, email broadcasts + recipients, device tokens, dismissed
duplicates, app config, and application audit logs. Each is a same-name copy with an `org_id` stamp
plus member / cross-table (`table_id`) FK remaps; `TARGET_ORDER` is set parent-before-child. Excludes
`listings` (FKs to `global_accounts`, not migrated) and the four no-`id`-PK tables
(`camp_settings`/`camp_years`/`reminder_settings`/`transaction_reconciliation_skipped`) — both need
follow-ups. Re-verified against the live source: 0 errors / 26 benign drops.

## [Waffles migration: dues tiers, givebutter widgets, important dates] - 2026-10-04

PLA-1307 follow-up (cutover coverage). Extends the migrated set with the tables the camp actually
needs that the original 7 + follow-ups omitted: `fee_tiers` (dues tiers) and `fee_assignments`
(which FKs to `fee_tiers`, resolved through its id-map), `givebutter_widgets`, and
`important_dates`. Adds them to `TargetTableName`, `TARGET_ORDER`, `TARGET_TABLES`, the shared target
schema, the seed, and the Zod enum. Re-verified against the live source: 0 errors / 9 benign drops
(`important_dates.slug`/`is_system` are not target columns).

## [Waffles migration: cross-table FKs resolve through the referenced id-map] - 2026-10-04

PLA-1307 follow-up. After the profiles fix, Execute still failed on `dues_payments` and
`shelter_assignments` (0 rows each): their FK columns (`payment_id → payments.id`,
`shelter_id → shelters.id`) were auto-copied as *source* ids, but `payments`/`shelters` get fresh
PKs, so every insert violated the target FK. Adds a `table_id` `FkRemap` variant that resolves a
column through another migrated table's recorded id-map (`mapKey`), and wires
`dues_payments.payment_id → payments` and `shelter_assignments.shelter_id → shelters`. The validator
now errors on a `table_id` remap without `mapKey`. Re-verified against the live source: 0 errors / 7
expected drops.

## [Waffles migration: self-referential profiles FK deferred] - 2026-10-04

PLA-1307 follow-up. Running Execute failed every table. Root cause: the `profiles` import inserts in
500-row chunks, and `profiles.referred_by_user_id` is a self-referential FK — a row in an earlier chunk
referring to a profile in a later chunk violated the immediate FK check, rolling back the whole table
(0 profiles), after which the dependent tables skipped or errored. Fixed by making
`profiles_referred_by_user_id_fkey` `DEFERRABLE INITIALLY IMMEDIATE` (migration
`20261004000000_pla1307_profiles_referred_by_deferrable.sql`, metadata-only) and running
`SET CONSTRAINTS ALL DEFERRED` inside the migration's write transaction so deferrable FKs are checked
once at COMMIT, after every profile row exists. Verified against the live target: the full chunked
profiles insert now succeeds. Non-deferrable FKs still check immediately.

## [Waffles migration default mapping reconciled to the live source] - 2026-10-04

PLA-1307. The seeded WAFW→PlayaOS mapping (`wafw-default-mapping.ts`) was reconstructed from the
port-time deltas (`members → profiles`, `*_member_id → *_user_id`, `payment_line_items →
dues_payments`), but the live Waffles source (`exampleprojectrefbbb`) has already applied those same
renames. Result: the Map-fields step blocked on four `dues_payments` required columns (its source
table `payment_line_items` no longer exists) and warned that the real `*_user_id` columns would be
dropped (they were orphaned by remaps pointing at non-existent `*_member_id` columns — a data-loss
path at Execute). The plan is now reconciled to the live source: same table/column names, `org_id`
stamps, and FK remaps on the real `*_user_id` columns. A new `auth_provisioned` id strategy
provisions/links a **target** auth user for every member and keys `profiles.id` on the resolved id
(the target project holds none of the source auth users, and 4 emails already exist there with
different ids), with children remapped to it. Validated 0 errors / 7 expected drops against the live
source. `fee_assignments`/`fee_tiers`, `user_profiles → suppressed_addresses`, and `discounts_applied`
remain flagged follow-ups; `context` docs note the open items in
`docs/plans/waffles-phase-3-migration-plan.md`.

## [Member-path banners announce to screen readers] - 2026-10-03

PLA-1302. The member surface rendered error banners with no live-region semantics, so a screen
reader heard nothing when a member failed to sign up for a shift, submit an onboarding gate, save
preferences, or sign a waiver (WCAG 4.1.3, AA). Fixed both error idioms — the daisyUI
`alert alert-error` banner (13 sites + 2 document dialogs) and the plain `text-error`
paragraph/div/span (8 more sites) — with `role="alert"`; the one dynamic success notice
(`profile-form`) carries `role="status"`. The review also removed `role="status"` from the static
server-rendered notices #2074 had added: a live region announces changes, not initial content. No
visual change. A source-scanning guard
(`apps/portal/src/__tests__/member-alert-live-regions.test.ts`) fails if a member error banner loses
its role or is downgraded to a non-alert role. The audit's claim that the admin half was already
correct is false — 25 admin banners share the gap, filed as PLA-1306.

## [Member checklist failures now surface] - 2026-10-03

PLA-1305. The member checklist called `sonner`'s `toast.error` on every failure path, but no
`<Toaster/>` is mounted in `apps/portal` — so failed toggles/adds/deletes were silent for every user
(WCAG 3.3.1). It now uses the mounted `@playa-os/portal-ui` toast (`useToast`), which already renders
`role="alert"`. No behavior-intent change; a defect + accessibility fix. New `checklist.test.tsx`
renders the real `ToastProvider` and asserts each failure path reaches the live region (mutation-
checked against the old sonner code).

## [The Build Log — static engineering blog] - 2026-10-03

PLA-1224. Adds the public engineering blog on the marketing root app: `/blog` (newest-first index),
`/blog/[slug]` (statically compiled), `/blog/rss.xml`, a generated Open Graph card per post, sitemap
+ `llms.txt` entries, and header/footer links. Posts are plain `.mdx` files under `src/content/blog/`
with Zod-validated frontmatter; reading happens at build time (no CMS, no client component per post,
no tracking). `next-mdx-remote` supplies `compileMDX`; `yaml` parses frontmatter because `gray-matter`
relies on a removed `js-yaml` API. Marketing layout gained `metadataBase` so file-convention OG images
resolve absolute. A new `context/intent/feature-engineering-blog.md` records the capability.

## [Apex legal + MCP links regression guard] - 2026-10-01

PLA-1235. Verified the published privacy/terms and MCP/OAuth endpoints already use the
non-redirecting hosts — the apex `playaos.app` serves 200 while `www.playaos.app` 307-redirects to
it, and `api.playaos.app/mcp` answers POSTs without a redirect — and locked it in with regression
guards: `connector-descriptors.test.ts` now fails on any `www.` URL in either published descriptor
and asserts every legal/icon URL uses the apex host, and `server-json.test.ts` asserts `websiteUrl`
is the apex form. No published surface (descriptors, `server.json`, `llms.txt`, sitemap, robots)
carries a redirecting `www.` link.

## [Phone verification domain + RLS hardening landed] - 2026-09-30

PLA-1272, part one. The pulled `phone_verifications` table let any authenticated member read every
member's OTP (`org_id = current_org_id()`); the table is now server-only (reads/writes via `dbAdmin`,
ADR-013) and is intentionally policy-less (deny-all for every session) — a member who could read a row
would have the OTP MAC and could brute-force the 6-digit code. `otp_code` is documented as an
HMAC-SHA256 hash. Adds the
`@playa-os/portal-data` phone-verification domain (Twilio adapter, hashed OTP, 10-min expiry, 5-attempt
cap, 60s resend cooldown) — inert unless `PHONE_VERIFICATION_ENABLED` + Twilio creds + the HMAC secret
are all set. 9 tests. `/api/v1` endpoints + client follow.

## [Summer-camp RSVP API + client landed] - 2026-09-30

PLA-1270, part three: `/api/v1/summer-camp/events` (list) and
`/summer-camp/events/{id}/rsvp` (GET/PUT/DELETE, member-scoped) expose the summer-camp flow;
domain `ContractError`/`NotFoundError` map to 409/404. `@playaos/api-client` (0.30.0) gains a
`summerCamp` resource and the OpenAPI spec is regenerated. The portal page is the last follow-up.

## [Summer-camp RSVP operations landed] - 2026-09-30

PLA-1270, part two: `@playa-os/portal-data/summer-camp/rsvp` — list active events, read a member's
RSVP, `upsertSummerCampRsvp` (locks the event row so the capacity check and insert cannot race;
enforces the RSVP status machine from `contracts/summer-camp`), and `cancelSummerCampRsvp`. Four unit
tests. `/api/v1` + client + portal page follow.

## [Summer-camp events + RSVP tables landed] - 2026-09-30

PLA-1270: start of the summer-camp (work-weekend) port. Adds org-scoped `summer_camp_events` and
`summer_camp_rsvps`, mirroring the Waffles shape (00050 + 00097) with multi-tenancy: members read the
org's active events, manage their own RSVP (`user_id = current_profile_id()`), and admins manage all.
RLS snapshot +2 tables / +6 policies; runtime suites green. The `portal-data` operations,
`/api/v1` endpoints, client, and portal page follow.

## [Photo-export API + client landed] - 2026-09-30

PLA-1217 complete: `/api/v1/photo-exports` (admin create/list/get/download with a signed URL) exposes
the export, and `@playaos/api-client` (0.29.0) gains a `photoExports` resource. The checked-in OpenAPI
spec is regenerated for the three new paths/schemas. With the producer (#2049), queue + Edge consumer
(#2048), and private bucket + job table (#2047), the Waffles admin member-photo ZIP export is reachable
end to end. The gallery UI remains an optional follow-up.

## [Photo-export queue + consumer landed] - 2026-09-30

PLA-1217, part two: the `photo_export` queue is registered end to end — `@playa-os/queue`
types/config, the Edge `process-queue` map, a `playaos_photo_export_queue` migration (plus the job
row's `profile_ids`), and the `photo-export` consumer. The consumer lazy-imports the service-role
client and `fflate` (a top-level `https://esm.sh` import cannot load under the Node vitest run),
builds a stored ZIP + members CSV, uploads it to the private `photo-exports` bucket, and records
counts on the job row. I/O is injected so the orchestration is unit-tested. The producer and
`/api/v1` endpoints are the remaining follow-up.

## [Waffles bulk member-photo ZIP export kept] - 2026-09-29

PLA-1217: recorded the port-or-drop call for Waffles' admin member-photo ZIP
export (a `photo_export_jobs` table, a pgmq queue + `photo-export-drain` Edge
worker, a bespoke ZIP/CSV builder, five routes, and a gallery UI). **Keep/port** —
WaffleCamp admins use it for the roster/name-board workflow, and the per-member
`/api/v1` photo (PLA-1263) does not replace one bulk artifact. Shape recorded in
[ADR-098](../../docs/decisions/098-member-photo-export-jobs.md): a new **private
`photo-exports` bucket** + signed downloads (the `photos` bucket is public,
5 MiB-capped, image-only), an org-scoped `member_photo_export_jobs` row with admin
`SELECT` RLS (writes via `dbAdmin`), and a producer → pgmq `photo_export` queue →
Edge `process-queue` consumer (ADR-069/083, not the cron-only ADR-089 path) that
streams the archive with `fflate`. Foundation (migration + Drizzle + RLS snapshot)
landed; producer/API/consumer follow on PLA-1217. Feature-freeze G7 rows stay
`gap`. Reverses an earlier drop call.

## [Configurable task status plumbing retired] - 2026-09-29

PLA-1283: `tasks/categories.ts` read `task_phases` / `task_priorities` /
`task_statuses` / `task_teams` by raw SQL with built-in fallbacks, and the task
status contract carried `allowedStatusSlugs` / `completedSlug` / `cancelledSlug`
/ `terminalSlugs` options fed from those rows. None of the four tables exists —
no migration, schema, writer, or admin UI — so every read threw and fell back.
Retired rather than added: `categories.ts` returns the built-in lists directly
(no `dbAdmin`, no `unstableCache`, no raw SQL), the contract enforces the
three-state `open`/`completed`/`cancelled` model and rejects anything else, the
admin actions and `POST /api/admin/tasks` no longer load status rows (the body
is `z.enum(TASK_STATUSES)` again), and `statusContractOptions` is gone. Recorded
as ADR-097; supersedes the custom-slug handling of PLA-1151.

## [Waffles Phase 4 closure audited] - 2026-09-29

PLA-1171: `docs/plans/waffles-phase-4-closure.md` records that the `waffles`
appearance token pack (PLA-1190), the atom/shell swaps (PLA-1191), and the
visual baselines (PLA-1273) have landed, and that Marketing/Sanity stay in
waffles-admin until the ops cutover (ADR-085). The only open item is Nick's
dogfood pixel-budget sign-off.

## [Orphaned profile-photo objects get a sweep] - 2026-09-29

PLA-1277 (follow-up to PLA-1263): profile photos upload to unique
`{profileId}/{uuid}.{ext}` keys, so only the immediately-replaced object is
cleaned inline; an abandoned presigned PUT or a crash leaves an unreferenced
object. New `runProfilePhotoSweep` (`packages/portal-data/src/members/profile-photo-sweep.ts`)
lists the `photos` bucket, compares against every `profiles.profile_photo_path`,
and deletes the orphans (image keys in the `{profileId}/…` or legacy
`{profileId}.<ext>` layout). It runs on the ADR-089 Node path — deletion needs
the Storage API, not a `storage.objects` row delete — registered as the
`profile-photo-sweep` job with a `cron_profile_photo_sweep()` invoker that ships
unarmed. Adds `listFiles` to the storage client.

## [Waffles Phase 1 closure audited] - 2026-09-28

PLA-1168: `docs/plans/waffles-phase-1-closure.md` reconciles the frozen 46-route
`gap` set with its closing tickets (G1–G15 all landed; the PLA-1198 port-or-drop
list resolved to rideshare drop, events/shopping/SMS kept via PLA-1270–1272) and
records the cross-cutting ACs (DustJunkie, Camp List, crons→pg_cron, Givebutter
idempotency, Expo push, burn-data, Apple auth, SheetDB). The remaining P1 items are
explicit deferrals, listed with a sign-off column in
`docs/plans/waffles-feature-freeze.md` for Nick's initials.

## [Waffles Phase 0 gate recorded] - 2026-09-28

PLA-1167: `docs/plans/waffles-phase-0-gate.md` records the kickoff gate for the
Waffles tenant merge. The feature inventory freeze (PLA-1176, 194 routes) and the
schema/RLS diff (PLA-1177) are done, and the org slug (`wafflecamp`) + production
hostname (`wafflecamp.com`) are decided (PLA-1178). The one open AC is the pooler
hard gate (PLA-1158 In Review; re-gate conditions in PLA-1175); the one-week
kill-switch is recorded there.

## [Dues attribution can no longer be silently orphaned] - 2026-09-28

PLA-1153 (parity waffles-admin #601 / WAFW-436): `dues_payments.user_id` kept the
legacy `payment_line_items_user_id_fkey` (ON DELETE SET NULL) from the
`payment_line_items → dues_payments` rename, with no replacement FK, so deleting a
profile silently nulled which member a dues line belonged to and the admin dues /
scholarships surfaces showed "Unknown". Migration
`20260928230000_pla1153_dues_payments_user_id_restrict_fk.sql` drops the dead
constraint and adds `dues_payments_user_id_profiles_fkey` ON DELETE RESTRICT (NOT
VALID + VALIDATE). `mergeAccounts` now reassigns `dues_payments.user_id` from the
duplicate to the primary before deleting it, so the duplicate-profile remediation
still works and attribution survives. Drizzle schema and the generated Supabase
types carry the new constraint name. Recorded as ADR-096.

## [Shelter contract preconditions surface as validation] - 2026-09-28

PLA-1152 (parity: waffles-admin #602): `withErrorHandling` now recognizes a
`ContractError` with `type === "precondition"` and returns it as `VALIDATION` —
logging a warning instead of a Sentry exception — so a shelter save that violates
a design-by-contract rule (e.g. a dimensioned shelter with no height) shows the
field-level message instead of "Something went wrong". Only `precondition` is
mapped; postcondition/invariant violations stay `UNKNOWN`. The check is
duck-typed in `packages/portal-infra/src/errors/contract-error.ts` because
`portal-data` depends on `portal-infra`. `POST`/`PATCH /api/member/shelter` use
the same helper to return `400` instead of `500`. Height was already enforced
server-side (and the create form already marks it required); the edit surfaces
now show that message instead of a generic failure. Recorded in ADR-001.

## [tsdown restores type-only export modifiers] - 2026-09-28

PLA-1149: tsdown's declaration generator (rolldown-plugin-dts 0.27.x) dropped the
`type` modifier from type-only exports, so `@playaos/api-client/schemas` and
`@playaos/mcp` declared names in a trailing `export { … }` list that the sibling
`.js` never exported. A consumer writing `import { ApplicationFormData }` (rather
than `import type`) typechecked and then hit a runtime `SyntaxError`. tsdown
0.23.0 (rolldown-plugin-dts ^0.28.5) emits inline `export type X` / `export
declare function`, fixing it; the dependency bump landed with the dev-dependency
group. Added `src/__tests__/dts-type-only-exports.test.ts`, which scans every
published package's built `.d.ts` and fails when a value-style export list names
something the sibling `.js` does not export — so a future tsdown change cannot
silently reintroduce the hazard.

## [Configurable task-status source slugs no longer TypeError] - 2026-09-28

PLA-1151: `isValidTaskStatusTransition` did `TASK_STATUS_TRANSITIONS[from].includes(to)`
on `from = context.task.status`, but the map is keyed only by the three built-in
slugs. A task stored with a configurable/custom status threw a `TypeError` on every
status change instead of a `ContractError`. The lookup is now guarded (unknown
source → `false`), and `assertValidTaskStatusTransition` accepts an optional
`terminalSlugs`: a built-in source still follows the static map, a custom source
allows any destination the caller already validated against `allowedStatusSlugs`
while refusing to leave a terminal status. `assertTaskStatusTransitionContract`
threads `terminalSlugs` through, and the portal task actions pass
`task_statuses.is_terminal` rows. Latent until a `task_statuses` migration lands —
that table is still absent from `supabase/migrations/` and not org-scoped (tracked
separately).

## [SAP slot reduction serializes against assignment writes] - 2026-09-28

PLA-1233: `upsertSapDayAllocation` counted assigned SAPs and then rewrote
`slotsAvailable` inside one transaction, but `createSapAssignment` inserted into
`sap_assignments` without touching the day row — so a concurrent create could
commit between the count and the update and leave `slotsAvailable` below the real
assigned count. Both `packages/portal-data/src/queries/sap.ts` and the mirrored
`apps/portal/src/app/admin/sap/actions.ts` now take a `SELECT ... FOR UPDATE` on
the `(year, access_date)` day-allocation row before any assignment write, and
refuse the write when the day is already full. The lock is keyed by date, not
org — the table is globally unique per `(year, access_date)` — and fails closed
when the row belongs to another org. The slot-reduction check holds the same lock
across its count + update, so assignment creation now enforces the cap the day
row advertises; a date with no day-allocation row stays uncapped (matching the
free-date entry in the assign form). `deleteDayAllocation` takes the lock before
counting too, so an in-flight create cannot be missed. New `No SAP slots
remaining for <date>` conflict on create and on moving an assignment's arrival
date. Adding a day allocation also refuses `slotsAvailable` below the count
already assigned to a previously-uncapped date, and every day-keyed write takes
a transaction-scoped `pg_advisory_xact_lock` on `(year, access_date)` first, so
the no-row paths (creating the first assignment vs. adding the allocation)
serialize even though `SELECT ... FOR UPDATE` locks nothing on an absent row.

## [Wait out pooler checkout timeouts on the reads PLAYA-OS-15 saw] - 2026-09-25

PLAYA-OS-15 (`PostgresError: (ECHECKOUTTIMEOUT) unable to check out connection
from the pool after 15000ms in Transaction mode`, 65 events, 2026-08-05 →
2026-09-16, production). Reproduced against the shipping versions
(postgres@3.4.9 + drizzle-orm@0.45.2) with a fake Supavisor that answers
`C ECHECKOUTTIMEOUT`:

- The mitigation wired in #1992 (`withPoolRetry` around the `/mcp` auth query)
  **never fired**: its predicate read `code`/`message` off the outer error, but
  Drizzle wraps the driver error as `DrizzleQueryError` and the
  `PostgresError` — the only carrier of `code: "ECHECKOUTTIMEOUT"` — hangs off
  `cause`. `isPoolCheckoutTimeout` now walks the cause chain (bounded, cycle-safe).
- The unhandled rejection Sentry reports is postgres.js's own connection-setup
  query (`fetchArrayTypes()` — `select b.oid, b.typarray from pg_catalog.pg_type`),
  whose promise is discarded at `connection.js:562-565`. No app-side code path
  awaited it, which is why the stack carries no app frames; a caller-side retry
  cannot silence that particular promise. Tracked as a follow-up.
- Two more reads that took the same failure in the same group are now retried:
  the anonymous public marketplace browse (`GET /marketplace`, marketing app) and
  the `/mcp` OAuth account-status lookup (`getGlobalAccountById`, the one auth-path
  DB call #1992 left unwrapped). Both are reads, so the retry is idempotent.

Regression coverage models the real wrapper (`packages/db/src/pool-timeout.fixture.ts`
builds a real `DrizzleQueryError`); the new tests fail against the pre-fix
predicate. Recorded as anti-pattern
[synthetic error fixture hides broken retry](../knowledge/anti-patterns/synthetic-error-fixture-hides-broken-retry.md).

## [Camp uptime probe retargeted at the portal health route] - 2026-09-25

PLAYA-OS-13: the camp uptime monitor polled `https://brc-pickleball-club.playaos.app/`,
which for an unauthenticated probe is a 3-hop cross-app redirect chain (portal
middleware → `/login` → `auth.playaos.app/c/<slug>/login`, the last hop reading org
branding from Postgres). Its 10 s check budget sits below Supavisor's 15 s
pool-checkout wait (PLA-1158), so 232 events of `timeout - Request timed out`
reported a camp that was merely slow as down. The monitor now probes
`/api/health` on the same host — public, single hop, no auth, no DB, still
exercising DNS, routing and org-from-host resolution — matching the
`playa-os-api — health` convention. `apps/portal/src/middleware.test.ts` pins the
contract: the probe path is served with no session lookup or refresh call, and `/`
still redirects to `/login`. Recorded as the
[liveness-probe-through-auth-chain](../knowledge/anti-patterns/liveness-probe-through-auth-chain.md)
anti-pattern.

## [Root marketing app stops reporting unrecognized Server Action POSTs] - 2026-09-25

PLAYA-OS-19: the App Router action handler (`next/dist/server/app-render/action-handler.js`,
error code E975) throws "Failed to find Server Action" for any multipart POST that is not a fetch
action and carries no `$ACTION_ID_*` field the running build knows — a form post with no action
fields counts, because `areAllActionIdsValid()` requires at least one action id and
`hasServerActions()` is build-wide. With 11 node actions in the production manifest, every page
route in the root app answers such a request with a 500, so junk-form bots and stale tabs produced
a Sentry event with nothing for us to fix. The `onRequestError` wrapper in `src/instrumentation.ts`
now drops that error before `captureRequestError` runs, matched on the framework message or
`__NEXT_ERROR_CODE === "E975"`; every other request error (e.g. `Failed to parse body as FormData.`,
`Invalid Server Actions request.`) still reports. Verified against a production build: multipart
POST to `/` → 500 and suppressed, malformed multipart → still forwarded to Sentry.

## [waffles-admin's PlayaOS backend facade] - 2026-09-24

PLA-1188: recorded the shape of waffles-admin's REST adapter (ADR-095): a
domain-operation facade under `src/lib/playaos/` — member-bound `getPlayaos(token)`,
an org-key-only `system.ts` fenced by an import-guard test, and one
`PLAYAOS_BACKEND` flag (default `legacy`, flipped once at Phase 5) with
production-refused per-domain overrides. The session domain is the first proven
through the seam (`GET /members/me`). Extends ADR-085/086.

## [Waffles appearance token pack for ui-kit] - 2026-09-17

PLA-1190 (Phase 4 of PLA-1171): added `packages/ui-kit/src/appearance/waffles.css`,
an opt-in token overlay that re-skins the kit with the Waffles Admin brand. Ships the
DaisyUI `waffles-light` theme from waffles-admin's `globals.css` plus a `waffles-dark`
companion (Waffles used DaisyUI's stock `dark`), and the matching `--playaos-*` colour,
type, radius and density values under `[data-theme="waffles-light"|"waffles-dark"]` /
`[data-playaos-appearance="waffles"]`. No component fork — the branded wrappers read the
overridden variables. Exported as `@playaos/ui-kit/appearance/waffles.css` (ui-kit
0.2.0); `waffles.test.ts` snapshots every token for review and asserts the pack covers
all brand tokens the kit consumes. Per ADR-084/085.

## [SheetDB seven-tab export ported to portal-data] - 2026-09-17

PLA-1187: ported waffles-admin's unified export into `packages/portal-data/src/sheetdb/`
— `unified-export.ts` (all seven tabs: Members, Shift signups, Shelters, Power, Headcount,
Dietary, Menu), `selectors.ts` (`strCell`/`joinList`), `client.ts` (typed errors,
Waffles-parity clear-then-create), `config.ts` (SheetDB API ID in Vault, per decision 030),
and `service.ts` (`syncGoogleSheets`). The `vehicle_pass_confirmation` Members column is
omitted — it does not exist on PlayaOS `member_camp_years`. Seeding the Waffles
`org_integrations` row waits on the Phase 3 tenant migration (PLA-1170); no `/api/v1`
trigger yet.

## [Retire PLA-328 member-status pg_net webhook] - 2026-09-17

PLA-1220: production `app.webhook_endpoint` / `app.webhook_secret` were unset, so
`trg_member_status_change` had been skipping every status change. Dropped the
trigger and `handle_member_status_change()`, and removed acknowledge-only
`/api/webhooks/db/member-status`. Status emails stay on the portal approval path.

## [Abort Givebutter activity import on DB outages] - 2026-09-17

PLA-1234 (waffles-admin #607): `givebutter-webhook-activities` rethrows
transient database failures (`57014`, `PGRST002`, connection drops) instead of
calling `logError` per activity or per camp, so a Supabase outage produces one
Sentry event from the job route rather than hundreds. Detection lives in
`@playa-os/portal-auth/transient-db-retry`.

## [Cron findings reach Sentry and admin digests] - 2026-09-17

PLA-1218: `cron_application_audit` / `cron_webhook_alerts` / `cron_scheduled_job_alerts`
keep their Postgres WARNINGs and soft-dispatch ADR-089 Node jobs when Vault is armed —
admin digests for interview desyncs, Sentry for webhook buckets and ledger failures.

## [Google admin token health on ADR-089 path] - 2026-09-16

PLA-1216: `google-token-health` job (unarmed) refreshes `admin_google_tokens`
within 48h and emails the token owner on refresh failure or 48h–7d expiry.
Edge `cron-token-expiry` removed (was never deployed). Cutover: does **not**
block — PlayaOS had zero rows at unschedule; arm when first calendar admin
connects or Phase 3 imports Waffles rows. `org_google_connections` out of scope.

## [Per-camp scheduled kitchen briefing] - 2026-09-16

PLA-1215: `kitchen-briefing` ADR-089 job (unarmed) emails an AI prep briefing for
each opted-in camp's local date. `kitchen_briefing_settings` stores opt-in +
recipient (no env identity); `kitchen_briefing_sends` claims `(org, date)` before
the AI call. Empty menus skip before any AI work. Briefing page uses the active
camp year.

## [Per-camp weekly member reminders] - 2026-09-16

PLA-1214: `member-reminders` ADR-089 job (unarmed) sends per-camp, per-type
weekly emails (payment, onboarding, documents, logistics, photo, attendance).
`reminder_settings` toggles default off; `reminder_sends` ledger is unique on
(org, type, profile, ISO week). Active camp year only; email only. Replaces
broken `getCronRemindersEnabled` / `getDefaultOrgId` master toggle.

## [Givebutter failed webhook import + replay routing] - 2026-09-16

PLA-1213: `givebutter-webhook-activities` job (unarmed) pages failed Givebutter
deliveries from a stored cursor into `webhook_logs`, de-dupes via
`givebutter_webhook_activities`, and enqueues `givebutter_replay`. Live receiver
writes `webhook_logs` on verified deliveries. Edge replay consumer POSTs to
`https://{slug}.{BASE_DOMAIN}/api/webhooks/givebutter` (no `x-org-host`). Deploy
the Edge fix before arming the job.

## [Givebutter reconciliation on ADR-089 Node path] - 2026-09-16

PLA-1212: hourly `givebutter-reconciliation` job (unarmed) settles delayed ACH
payments via `processGivebutterPayment`, enqueues `givebutter_refund`, and alerts
once (persistent markers) on unmatched transactions, false refunds, and inactive
mapped campaigns. Detect-only `reconcileTransactions` removed. No confirmation
email from reconciliation.

## [Applicant socials as clickable buttons] - 2026-09-16

PLA-1087: admin application detail parses free-text `applications.socials`
into platform buttons (URLs, `IG:` labels, bare `@handles`) while keeping
unrecognized text visible. Directory profile cards already use structured
`socialMedia` jsonb — this path is only for the free-text application field.

## [BM occurrences materialization] - 2026-09-16

PLA-1183 / [ADR-094](../../docs/decisions/094-bm-occurrences-materialization.md):
add public `bm_occurrences` and rebuild it from `bm_events.occurrence_set` after
each successful event `bm_sync`. Ports waffles ADR-0002 diff helpers for tests
and push-copy formatting. No separate `sync-burn-data` Edge Function — existing
`bm_sync` enqueue remains the admin/cron path.

## [Expo push worker on process-queue] - 2026-09-16

PLA-1182 / [ADR-093](../../docs/decisions/093-expo-push-worker.md): replace the
PLA-532 OneSignal ack-drain stub with an Expo push consumer. Loads active
`device_tokens` for the message's `orgId`, posts to Expo's push API, logs to
`notification_log`, and deactivates `DeviceNotRegistered` tokens. Push queue
payloads now require `orgId`. Device registration remains
`POST /api/member/devices` — web cutover does not depend on mobile using the
worker yet.

## [Camp-scoped MCP packing and bins] - 2026-09-16

PLA-1209 / [ADR-092](../../docs/decisions/092-camp-scoped-mcp-packing-and-bins.md):
build (not drop) Waffles ChatGPT camp packing parity on hosted `/mcp`. New tools
`playaos_camp_packing_list` and `playaos_camp_bins` take `orgSlug`, resolve
membership through `withOrgAccount` (wrong-camp deny), and respectively return
`getResolvedPackingList` with that camp's layer and the caller's packing
containers (Waffles `pack_bins`). Personal `playaos_my_packing_list` stays
`orgId: null`. Connector descriptors and the packing MCP guide updated. Cutover
user notice remains gated on the PLA-1173 OAuth precheck inventory.

## [Apple Sign In server-to-server webhook] - 2026-09-16

PLA-1184: `supabase/functions/apple-auth-webhook` verifies Apple JWTs (`iss`/`aud`/
signature/`exp`/`iat`, JWKS cache with cooldown-gated force-refresh on unknown
`kid`) and, on `consent-revoked` / `account-delete(d)`, bans the Supabase auth
user, marks linked camp profiles and `global_accounts` inactive, and revokes
`pk_user_*` keys. Email relay toggles are logged only. Access gates reject inactive
accounts on portal auth, REST member/public JWT paths, hosted MCP OAuth, and
platform org-owner access. `verify_jwt = false` — Apple's signed payload is the auth.

## [Bike-rental waiver consent persisted] - 2026-09-16

PLA-1205, [ADR-091](../../docs/decisions/091-persist-bike-rental-waiver-consent.md)
(amends [ADR-088](../../docs/decisions/088-per-org-integration-config-without-credentials.md)
§7). New `bike_rental_consents` table (`packages/db/src/schema/bikes.ts`, migration
`20260915030000_pla1205_bike_rental_consents.sql`) records a consent-audit row —
vendor request id, waiver version + sha256 text hash, accepted checkboxes, bike
model/type — after a successful DustJunkie vendor call. Phone and billing address
still pass through unstored (ADR-088 unchanged on that point). Idempotency is an
app-level short-window (5 min) duplicate check on `(orgId, profileId, bikeModel,
bikeType)`, not a client key; `POST /bike-rentals/requests` returns the earlier
request with `duplicate: true` instead of re-calling the vendor. The consent write
runs in the same `dbAdmin` transaction as the existing profile-name backfill,
*after* the vendor call (no rollback path for a real reservation); a write failure
there is logged and never turns a successful booking into a user-facing error.
RLS: member reads own rows, admin reads the camp's, no write policy (dbAdmin-only
writes). `@playaos/api-client`'s `BikeRentalRequestResult` gains an optional
`duplicate` field.

## [SAP allocation on /api/v1] - 2026-09-15

PLA-1202 / coverage gap G14: SAP (Special Access Pass — early/overnight
vehicle arrival) admin routes on `/api/v1` — `GET`/`PUT /sap/allocation`,
`GET`/`PUT /sap/day-allocations`, `GET`/`POST`/`PATCH`/`DELETE
/sap/assignments`. New `sap:read`/`sap:write` scopes; all routes require an
admin/super_admin member token — the portal feature has no member-facing UI,
so v1 mirrors that rather than opening a member-read tier. Year is always the
org's active camp year (never caller-supplied), and day-allocation writes keep
the actions.ts cross-org collision guard (`sap_day_allocations` has a global
`UNIQUE(year, access_date)` with no `org_id`). Domain logic extracted to
`packages/portal-data/src/queries/sap.ts`; `apps/portal/src/app/admin/sap/actions.ts`
is untouched. `@playaos/api-client` `sap.allocation`/`sap.dayAllocations`/`sap.assignments`
wrappers added.

Gap G15 (Google contacts sync) resolved with **no new code**: the sync
trigger uses a per-person Google OAuth token
(`getValidGoogleAccessToken(profileId)`), which is the documented
[anti-pattern](../knowledge/anti-patterns/personal-oauth-via-org-api-key.md) —
a camp API key has no user identity to answer "whose Google account?" — so
contacts-sync stays a portal-only admin action.

## [Member bike rental cancel on /api/v1] - 2026-09-15

PLA-1232 / coverage gap G10: `DELETE /members/bikes/{rentalId}` cancels an
in-house fleet rental for the acting member (`requireMember`, fail-closed).
Domain helper `cancelBikeRental` in `@playa-os/db`; portal action + member API
route call the same helper. `@playaos/api-client` `bikes.cancelRental` + wiring pin.

## [Admin tasks use active camp year] - 2026-09-15

PLA-1150: `/admin/tasks` list + `createTask` derive year from `getActiveYear(orgId)`
instead of `new Date().getFullYear()`. No active year → empty Card on the page /
`ValidationError` on create (same shape as scholarships/tickets).

## [Order-independent unit tests] - 2026-09-15

PLA-1201: fixed Vitest order flakes — `mockResolvedValueOnce` queues that
survived `clearAllMocks` (documents/sign), call-index `dbAdmin.select` mocks
that raced under `Promise.all` (member directory), and fake timers left armed
across files (`application-actions` + root `src/test/setup.ts`).

## [Embed-admin and member writes on /api/v1] - 2026-09-15

PLA-1203 / ADR-087: promoted authenticated admin writes (members, applications
transition/annotations, dues, org, announcements, givebutter, scheduling,
calendar, booking-tokens) and member writes (`PUT /members/me`,
`DELETE /shifts/signups/{id}`) onto `/api/v1` with org key +
`X-PlayaOS-Member-Token` and `isAdminMember` where required. Embed aliases keep
the old Bearer-JWT auth; `@playaos/api-client` dual-paths to v1 when
`withMember()` is set.

## [Camp packing-layer /packing/camp-items on /api/v1] - 2026-09-14

PLA-1204: moved camp packing-list category/item writes into `@playa-os/portal-data`,
rewired portal admin actions to call them, and exposed admin-only `GET`/`PUT
/packing/camp-items` (slug identity, ADR-071) with api-client wrappers and OpenAPI.

## [Fleet bike GET by id on /api/v1] - 2026-09-14

PLA-1206: `@playaos/api-client` `bikes.get` already requested `GET /api/v1/bikes/{id}`, but the
router only registered list/create plus PATCH/assign. Added the org-scoped read (members:read,
404 out of org), regenerated OpenAPI, and pinned the client↔route pair in the v1 wiring guard.
Full v1 SDK↔route parity (embed-style PLA-1199) remains a follow-up.

## [CI gate replaces Graphite; docs-only checks still succeed] - 2026-09-14

Removed `withgraphite/graphite-ci-action` from `ci.yml` and `lint-postgres-migrations.yml`.
Docs-only PRs are detected by an explicit `ci_gate` job; required checks always run but
short-circuit to success so GitHub auto-merge is not blocked by skipped/neutral statuses
(ADR-056 amended).

## [API v1 auth and rate limits run once per request] - 2026-09-14

PLA-1207: every `/api/v1` domain router mounts at `/` with `.use("*", ...withApiKey*)`, so Hono
ran each preceding router's `apiKeyAuth` + `rateLimitByPlan` (and `memberAuth` when present) for
every request. A call to a late-mounted route could validate the API key and increment the plan
counter dozens of times, so effective limits were a fraction of the published ones and varied by
route. Middleware is now idempotent for the request: key validation, rate-limit counting, and
member JWT resolution each happen at most once. Published plan limits apply as documented.

## [Verified custom domains unlock auth redirects] - 2026-09-14

PLA-1221 (split from PLA-1178): when a plan-allowed org saves a custom domain in platform
settings, PlayaOS attaches it to the portal Vercel project, shows DNS instructions, and only
adds the origin to the auth redirect allowlist after Vercel reports DNS/SSL verified. Unverified
hosts are refused. Camp session bounce stays on `{slug}.{BASE_DOMAIN}` (Supabase cookies are
`Domain=.{BASE_DOMAIN}`); verified custom hosts are for hosting + absolute allowlisting, not
cookie-bearing bounce. Env `ALLOWED_REDIRECT_ORIGINS` remains a break-glass overlay (ADR-090).

## [Scheduled jobs that need Node: ADR-089 and the Waffles cron mapping] - 2026-09-14

PLA-1185 maps waffles-admin's 16 scheduled jobs onto PlayaOS: 12 Vercel Cron routes, three pg_cron
jobs and a Givebutter queue consumer. ADR-083 allowed two ways to run scheduled work, a plpgsql
function or a queue drained by the Edge `process-queue` function. Five of the six Node-path jobs
need `@playa-os/portal-data`, a camp's own email provider, the AI SDK or a Givebutter API key, and
neither SQL nor Edge can reach them. Google token health is the exception: an Edge function already
works, and PLA-1216 moves it onto the Node path so it shares the run ledger, key, and arming
contract rather than keeping a one-off Edge cron.

**Decided (ADR-089, amending ADR-083).** pg_cron stays the only scheduler and gains a third path.
`_invoke_scheduled_job()` reads a URL and a dedicated key from Vault and POSTs through pg_net to a
key-guarded `services/api` route, `POST /api/internal/jobs/:job`, which runs a registered handler
over portal-data. The contract:

- its own key, never `queue_worker_key`, checked hashed and timing-safe (503 when unset, 401 on a
  mismatch);
- a run ledger with a lease, a watchdog that also catches a job that never ran, and Sentry on
  failure;
- nothing scheduled until a job's own arming step;
- per-camp jobs run camps one at a time, each in its own try/catch, using the active camp year and
  never `getDefaultOrgId` or env identity.

`/api/internal/*` is machine-only and never a product surface. `/api/webhooks/db` and `/api/public`
already sit outside `/api/v1`. ADR-089 also records the existing PLA-328 pg_net trigger, which reads
GUCs and skips when they are unset, as prior art that does not meet ADR-069.

**The mapping of record is in ADR-089:**

- **Kept:** stale-bookings, draft-cleanup, email drain, the BM sync, the three Givebutter queue
  consumers.
- **Reduced to log-only until PLA-1218:** application-audit and webhook-alerts. Their per-camp
  rewrite is PR #1957.
- **Dropped:** Givebutter catalog sync and tier drift.
- **Ported on the Node path:**
  - email retry, armed by PLA-1211;
  - reconciliation, PLA-1212 and a cutover blocker. It alerts once on unmatched transactions and
    never creates payments;
  - webhook-activity import, PLA-1213;
  - reminders, PLA-1214;
  - kitchen briefing, PLA-1215;
  - token health, PLA-1216.
- **Missing feature:** photo export, PLA-1217.
- **Waffles' 12 routes** are each shimmed in the release that arms their counterpart or records their
  drop, no earlier than the Phase 3 cutover, then deleted in Phase 6 (PLA-1219). Jobs that do not
  block the cutover may lapse for Waffles until their tickets arm them.

This PR changes docs only: nothing is scheduled and no code changes. The switched-off path lands in
PLA-1185 PR 3. Feature intents are unchanged apart from new links, because no behaviour ships here.

### Added

- `docs/decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md`
- `context/decisions/031-node-scheduled-jobs-via-api.md`

### Updated

- `docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md`: amended by ADR-089 in three places
  (Decision, Bad/Risks, Notes)
- `docs/decisions/054-…`, `069-…`, `085-…`, `087-…`: link ADR-089
- `context/decisions/025-pg-cron-scheduled-jobs.md`: amended by 031
- `context/decisions/010-api-paradigm.md`, `context/intent/feature-communications.md`,
  `context/intent/feature-dues-and-payments.md`: link 031
- `context/knowledge/patterns/background-queue-work.md`: links 031 and ADR-089

### Fixed

- `docs/plans/waffles-feature-freeze.md`: the 12 `/api/cron/*` rows and `/admin/settings/cron` now
  carry each route's real decision and ticket instead of a blanket "becomes pg_cron". Their status
  stays `drop`, since Waffles stops owning each route after the cut, so the counts are unchanged.
- `docs/plans/waffles-api-coverage.md`: Waffles has 12 cron routes, not 13
- `docs/runbook.md`: the Vercel Cron and `CRON_SECRET` sections are marked superseded
## [Switched-off scheduled job path; email retries made safe for many camps] - 2026-09-14

PLA-1185 adds the third pg_cron path from ADR-089, switched off. pg_cron would call
`cron_email_retry()`, which goes through the Vault-backed `_invoke_scheduled_job()` and pg_net to a
key-guarded `POST /api/internal/jobs/:job` on services/api, which runs the job in portal-data. Each
run is recorded in `scheduled_job_runs`, whose `running` row is the per-job lease, and
`cron_scheduled_job_alerts()` warns on failed, orphaned, never-run and stuck runs, stuck backlog and
unreleased claims.

**Nothing is scheduled.** The migration has no `cron.schedule`, no Vault rows are written, and the
route answers 503 until `SCHEDULED_JOBS_KEY` is set. Arming is PLA-1211. The route's registry has a
no-op `ping` job for the arming probe, so that probe sends no email. `_invoke_scheduled_job()` trims
the Vault values and refuses an `api_base_url` that is not https.

**The retry executor had to change first.** It was written for one camp, and a scheduled run would
have covered every camp at once:

- **From address:** retries were sent as env `EMAIL_FROM` or the hardcoded PlayaOS sender, even
  through a camp's own SMTP or Resend account. They now go out as the camp, under
  `settings.emailFromName` or else the camp name, quoted or RFC 2047-encoded as the header needs. A
  camp's own SMTP server is used when its login is an email address, sending as that address. Every
  other camp, Resend integrations included, sends through the managed SES sender under its own
  name, because nothing records which senders those accounts have verified.
- **Circuit breaker:** it was keyed only by recipient domain, so one camp's broken provider could
  defer every camp's mail to, say, gmail.com. It is now keyed by camp and domain, and a per-camp run
  half-opens only that camp's breakers.
- **Overlapping runs:** the session advisory lock 90210 is gone. Lock and unlock ran as separate
  pooled statements and could leak, which would silently stop retries. A row is now claimed
  `pending → in_progress` before it is sent, so overlapping runs cannot send it twice, and a run's
  final write applies only while it still holds the claim. A claim abandoned for 15 minutes is
  released with the attempt counted and the normal backoff, so a crash loop ends at the attempt cap.
  `cron_email_retry()` opens its gate for such a claim, so it is released even when nothing else is
  due.
- **Starvation and time limits:**
  - An all-camps run goes round-robin by camp, at most 25 rows per camp.
  - It starts rows for 30 seconds and caps each send at 20 seconds, so a run ends inside the route's
    60-second limit.
  - SMTP connect, greeting and socket timeouts are now 10, 10 and 20 seconds, down from
    nodemailer's minutes. SES calls have 5- and 15-second connection and request timeouts.
  - A failed sender lookup (a database or Vault error) puts the row back without spending an attempt
    or counting against the breaker.
  - A run is `partial` when due rows are left over, not when the clock ran out.
- **Backlog:** the scheduled run sends only rows that became due in the last 24 hours
  (`RETRY_AUTO_WINDOW_MS`), so an outage never sends months-late mail automatically. Older rows wait
  for an admin Retry, and are reported until they have been due for 7 days. The per-camp path is
  unchanged.

**Browser roles:** six older cron `SECURITY DEFINER` functions (`_invoke_queue_worker`,
`_invoke_ses_events`, `cron_stale_bookings`, `cron_draft_cleanup`, `cron_bm_sync_alerts`,
`cron_bm_embedding_alerts`) were revoked only from `PUBLIC`, so the anon key could call them over
RPC. EXECUTE is now revoked from `anon` and `authenticated`.

**Sentry:** services/api now drops `Authorization`, `Cookie`, `x-camp-key` and
`x-supabase-webhook-secret` from events before sending. Sentry's own scrubbing left request headers,
including bearer API keys and the job key, on error events.

**Removed:** `apps/portal/src/app/api/cron/email-retry` and `givebutter-catalog-sync`. Nothing
scheduled them, the portal middleware blocked machine callers before `CRON_SECRET` was checked, and
the catalog sync wrote nothing.

**Not changed:** the first send in `sendEmail()` still uses env `EMAIL_FROM`. Only retries use the
camp's sender.

## [Expired scholarships can be reactivated] - 2026-09-14

The scholarship state machine now allows `expired → assigned`. Before, `expired` was terminal, so
the reactivation branch in `updateScholarshipStatus` could never run: the only way to reach it was
a test that mocked the transition validator. With the contract open, that branch is real, and the
test that proves the discount code turns back on only after the status write lands now runs
against the actual contract.

`used` stays terminal, and `expired → used` is still refused: a reactivated scholarship has to be
`assigned` before it can be used. Expired rows on `/admin/scholarships` now show a Reactivate
button, which goes through the same finance-gated, org-scoped `updateScholarshipStatus` path as
Expire and Mark Used.

## [Camp List reframed: decommissioned, not an OAuth provider] - 2026-09-13

PLA-1181 asked to port waffles-admin's "Camp List OAuth provider" into portal-data. The source
shows nothing to port:

- Camp List used Waffles as its OAuth provider only from 2026-03-03 to 2026-04-06, then moved to
  Clerk. It was decommissioned on 2026-06-29 and now redirects to the PlayaOS marketplace.
- waffles-admin's `src/lib/camp-list` issues and validates no tokens and holds no secret. It inserts
  the onboarding "space available" listing into a table nothing has read since 2026-03-10.
- playa-os already deleted its copy in #1212.

**What changed in the docs:**

- ADR-088, context decision 030, the tenant-flag pattern and the tenant schema diff no longer name
  Camp List as a Vault-backed `org_integrations` follow-on.
- The API coverage and feature-freeze plans drop the "Camp List OAuth IdP" row and set
  `/oauth/consent` to drop.
- They also record a gap the old wording hid: Waffles' ChatGPT camp packing and bins tools have no
  PlayaOS equivalent (PLA-1209). PlayaOS `/mcp` already serves other camp tools (camps, members,
  shifts, approval) through a per-call `orgSlug` checked against membership and CASL; it has no camp
  packing or bins tools.

**Decided:** the onboarding listing is dropped, and the 7 Waffles `listings` rows, their child tables
and the `listing-images` bucket are not migrated. Removing the Camp List code from waffles-admin is
PLA-1210.

## [Application-audit and webhook-alert crons report per camp] - 2026-09-13

`cron_application_audit()` and `cron_webhook_alerts()` now raise one warning per
camp instead of one platform-wide count (PLA-1185). A global number said
something was wrong but not where. The application audit names each camp that
has `interview_scheduled` applications with no confirmed future booking. That
check is also stricter than before, not just regrouped: a booking now counts only
if it is recorded under the application's own org, where the old query accepted
one from any org. Both booking insert paths write the application's org, so
existing data should not trip it, but that is unverified against production. The
webhook alert groups the last 6 hours of failures by camp and provider.

Both are still log-only: `RAISE WARNING` into the Postgres log, with no email,
queue message or HTTP call, and the pg_cron schedules are unchanged. Parity with
Waffles stays reduced, since Waffles also sent a digest email and a Sentry
event. PLA-1218 covers routing these warnings to someone who reads them.

The functions now run with an empty `search_path` and schema-qualify every name.
Both re-raise after logging, so a name that failed to resolve would fail the
daily run; `pla1185-org-aware-cron-audits.integration.test.ts` executes both
under `pnpm test:rls` to catch that. EXECUTE is also revoked from `anon` and
`authenticated`, which the baseline schema had granted explicitly.

Feature intents unchanged: this is operator-facing Postgres logging, with no
user-facing capability. Both jobs stay on the pg_cron path set by
[ADR-083](../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md)
([decision 025](../decisions/025-pg-cron-scheduled-jobs.md)).

## [DustJunkie bike rentals ported onto PlayaOS] - 2026-09-13

waffles-admin's DustJunkie bike rentals now live in PlayaOS (PLA-1180). The
library moved into `@playa-os/portal-data`, and five `/api/v1/bike-rentals`
routes front it:

- the catalog;
- the waiver;
- a member's reservation request;
- reservations;
- members who want a bike but have not reserved one.

PLA-1189 can now swap Waffles' call sites onto `@playaos/api-client` and delete
its vendor-facing modules (client, pricing, reservation, reservations, waiver).
Waffles keeps its presentation helpers (`bikeImageSrc`, `titleCase`, the
`/public/bikes` assets), since no route returns an image or a display label.

DustJunkie is an outside rental company, reached through reverse-engineered
public endpoints with no authentication. It owns the inventory, the prices, the
reservations and the payment. Waffles kept the camp's DustJunkie identity in env
vars with Waffles values as `??` defaults, so a deployment missing them booked
under Waffles, and a blank value got through anyway.

**Most of the design work went into where the per-camp switch lives.**
[ADR-088](../../docs/decisions/088-per-org-integration-config-without-credentials.md)
puts it in one `org_integrations` row:

- `provider 'dustjunkie'`;
- `is_active` as the flag;
- the four identifiers in `metadata`;
- no credentials and no Vault.

It is the first row in that table with no secret, and the first that is not an
email provider. The second point matters. `getEmailProvider` picks the first
active `transactional` row without checking `provider`, and `transactional` is
the column default. A DustJunkie row written with the default would have
shadowed Waffles' email provider. Its empty credentials would then have sent
Waffles' mail through the SES fallback, and nothing would have errored. So the
category is `bike_rentals`, always written explicitly. The obvious alternative,
`organizations.features.BikeRentals`, was rejected because it is default-allow
when the key is absent. That fails open for a vendor that files bookings under a
camp name, and a flag cannot hold the identifiers anyway.

The routes sit in their own namespace rather than on `/bikes`. The in-house
fleet is uuid rows under a status CHECK. DustJunkie has vendor string ids,
free-form statuses, and nothing stored locally. The first draft gave the reason
as a future `/bikes/{id}` route collision. Review caught that this was false,
since Hono matches routes in registration order, and the ADR now gives the real
reason.

Scoping follows ADR-086:

- **Request:** self-only, and any camp profile can submit, applicants included.
- **Reservations:** `scopeToMember`, the `GET /dues` rule. `admin` and
  `super_admin` can see the whole camp, and everyone else sees their own rows.
  The `operations` sub-role gets nothing extra.
- **Member filtering:** runs inside portal-data. DustJunkie returns every renter
  in the camp, and other renters' rows never reach the router.

**Nothing is persisted, by decision.** Requests and waiver consent go straight
to DustJunkie, which stays the record. That keeps phone numbers and billing
addresses out of PlayaOS. The cost is no local consent trail, possible duplicate
submits, and matching members to renters by email alone.

An adversarial review of the plan changed the design in several places before
the code settled:

- **Attendance filter:** the interest list had dropped Waffles' `not_attending`
  filter, so members who declined the camp would have shown up as "interested,
  not reserved".
- **Error mapping:** network failures and vendor schema mismatches would have
  surfaced as 500s. Every vendor failure is now a typed `DustjunkieError`, mapped
  to 502. Because the error handler skips Sentry for any `ApiError`, the 502 is
  captured explicitly.
- **Catalog `total`:** it was an inventory *count* whose name collided with the
  checkout total. It is now `totalCount`, and each item also carries
  `transportFee`, `estimatedTotal` and `framePreference`, so Waffles can delete
  its pricing code.
- **Member email:** falls back to the member token's auth email when the profile
  has none (ADR-060).
- **Name backfill:** tests for `""`, because PlayaOS names are `NOT NULL DEFAULT ''`.
- **Interest year:** `getActiveCampYear` still falls back to the calendar year
  when no camp year is active. This is documented rather than hidden.
- **`bike-image` tests:** ported along with the other six lib test files.

The Waffles swap has to absorb two contract changes. Sold out is **409** where
Waffles returned 400. A vendor outage is a hard **502**, where Waffles degraded
each page section on its own.

Out of scope:

- the `GET /bikes/{id}` client drift;
- MCP tools;
- portal UI;
- member cancel (DustJunkie exposes none);
- the booking-link email, which waits on v1 email send (G9);
- the interest-survey semantics of `POST /members/bikes/interest`.

### Added

- `docs/decisions/088-per-org-integration-config-without-credentials.md`
- `context/decisions/030-per-org-integration-config-without-credentials.md`
- `context/knowledge/patterns/org-integration-tenant-flag.md`
- `packages/portal-data/src/dustjunkie/*`: config, errors, client, schemas, pricing, format, bikes, bike-image, waiver, reservation, reservations, interest, service, and their tests
- `services/api/src/routes/v1/bike-rentals.ts` and its route tests
- `@playaos/api-client` `bikeRentals` namespace

### Updated

- `context/intent/feature-camp-logistics.md`: in-house fleet plus vendor rentals, acceptance criteria
- `context/intent/feature-public-api-and-embeds.md`: bike-rentals resource
- `context/intent/feature-multi-tenancy.md`: per-camp integration switch
- `context/knowledge/patterns/domain-logic-in-portal-data.md`: links the new pattern
- `docs/glossary.md`: **DustJunkie**, **Bike Rental Request**, and **Bike Rental** now covers both models

### Fixed

- `docs/plans/waffles-tenant-schema-diff.md`: the DustJunkie waiver is hardcoded vendor text and never read `waiver_templates`
- `docs/plans/waffles-feature-freeze.md`: `/member/bikes` is DustJunkie, served by `/api/v1/bike-rentals`; `/member/bike-interest` is flagged for its survey-semantics mismatch
- `docs/plans/waffles-api-coverage.md`: DustJunkie moved from Missing to Served

## [Givebutter webhooks made safe for the Waffles dual-run] - 2026-09-12

PLA-1186 asked whether Givebutter webhooks are idempotent enough to run the
Waffles tenant on PlayaOS. Replayed one at a time, all three events already
were: the payment is find-or-insert on its globally unique transaction id, a
ticket's dues line keys on `givebutter_ticket_id`, and a success replay after a
refund is skipped. Three real gaps remained.

**Concurrent delivery.** `transaction.succeeded` looks for an existing dues line
by payment and description, then inserts if absent. Two overlapping deliveries
could both see "absent" and both insert. A unique key cannot fix it —
`(payment_id, description)` has legitimate duplicates in production when one
purchase carries two identical tickets. Both processors now take a
transaction-scoped advisory lock on the Givebutter transaction id before reading
anything, so the second delivery waits and then sees the first one's rows.
Ticket and transaction events for one purchase share the key, so they serialize
too. Refunds do not take that lock, so review caught a second race: a refund
committing between the processor's status read and its update was overwritten
back to succeeded. Both processors now read the payment status under a
`FOR UPDATE` row lock, which `apply_givebutter_refund` also takes. A dues line a
ticket adds after a refund is recorded refunded.

**Gmail dot-variants (WAFW-462).** Payers matched on the exact address, so
`first.last@gmail.com` paying for a `firstlast@gmail.com` account made the
receiver create a second auth user and a phantom profile that held the dues
while the real member showed unpaid. Matching is now exact first, then
dot-insensitive for `gmail.com` / `googlemail.com` only. `+tag` stays
significant, departing from the WAFW-462 proposal, because plus-addressing is
used for deliberate separate identities. Before creating a member, the receiver
looks the address up in `global_accounts` the same way and links the existing
account. An address matching several people is never guessed: a ticket is acked
and creates nothing, and a payment is recorded unattributed and logged.

**Refund before payment.** The refund consumer threw a plain error when the
payment row did not exist yet, spending one of five retries per minute and
dead-lettering the refund within minutes. It now throws `DeferredError`, which
waits without spending retries and is still bounded by `MAX_DEFERRALS`.

## [Decided: the admin surface moves to /api/v1] - 2026-09-12

The PLA-1194 audit found the ADR-054 boundary does not hold — the admin writes
live on `/api/embed/v1/admin/*` behind an admin Supabase JWT, not on `/api/v1`.
Nothing about them is an iframe widget. They landed there because when they were
built nothing on `/api/v1` could carry a person; ADR-086 and PLA-1195 supplied
that piece. [ADR-087](../../docs/decisions/087-authenticated-writes-move-to-api-v1.md)
records the call (PLA-1196).

**Decision: the whole `/api/embed/v1/admin/*` tree moves, reads included** —
it is the admin-console surface, not a widget surface, and its reads
(application annotations, Givebutter lists, interviewer availability, calendar
status, booking-token lookup) are as authenticated as its writes. The three
authenticated *member* writes on `/api/embed/v1/*` (`PUT /members/self`, shift
signup, shift cancel) move with it; they already require a person's JWT, so they
are the cheaper half of the same change.

Four review rounds narrowed this. The first draft moved only `/admin/*` writes
while claiming the embed surface would keep "iframe widgets and public flows,
nothing else" — which left both the member writes and the admin reads behind and
made the claim false. Scope now matches the claim.

Embed keeps the widget reads and the public applicant flows, and the ADR now
lists them per endpoint rather than describing them as a group — four review
rounds went to that one paragraph, each correcting a different over-broad
summary of it. The contracts genuinely differ: `/config` and `/commitments` are
camp-key-only and public; `/directory`, `/directory/{memberId}` and `/dues/me`
take a camp key **plus a Bearer token**, so they are authenticated and still
stay, because they serve cross-origin iframes. So the target is not "one
credential pair for every authenticated operation" — it is one pair for every
camp-facing operation outside that table. Migrating by "authenticated ⇒ move"
breaks the directory and dues widgets.

Org key plus the member token, `requireMember(c).role` gating the admin
operations, embed paths kept as deprecated aliases until waffles-admin cuts
over.

The ADR records that the audit's original cost estimate was wrong, because the
cheap version is the one someone would otherwise inherit. "~20 route moves, the
auth wrapper changes" missed two things found while reviewing PLA-1199. Neither
authenticator can be re-pointed — the admin routes use
`authenticateEmbedAdminRequest()` (which also carries the
`profile_role ∈ {admin, super_admin}` gate) and the member writes use
`authenticateEmbedRequest()`, but both demand `org_id`/`profile_id`/`profile_role`
claims the member-token path does not use. And the two surfaces carry the
person's JWT in *different headers*, so every caller has to move it from
`Authorization` to `X-PlayaOS-Member-Token`. That makes it a client-visible
migration with a compatibility window, not a refactor.

It does not change the answer. (B) — blessing embed-admin as a second
first-party seam — trades a one-time migration for a permanent ambiguity, and
every future endpoint would inherit the same coin-flip about which surface owns
it.

Also written down because it is easy to read past: the target is one credential
pair for every camp-facing operation *not* on ADR-087's retained-endpoints
table. That table is the whole exception list, and it is not only public flows.
Waiver sign, anonymous application submit and `/schedule/{token}` booking stay
public — an applicant has no member token yet, by definition. `/config` and
`/commitments` stay public reads. The `/directory` and `/dues/me` widgets stay
on `/api/embed/v1` with camp key + Bearer, authenticated but retained, so the
migration must not move them or change the headers they send.

Scoped deliberately to the decision. The route moves, per-route non-admin 403
tests, `@playaos/api-client` wrappers and OpenAPI regeneration are a separate
ticket: PLA-1188 needs the answer, not the finished migration, and folding a
client-visible auth change into a decision ticket is how a 5-point estimate
becomes a 13-point one mid-flight.

### Added

- `docs/decisions/087-authenticated-writes-move-to-api-v1.md`
- `context/decisions/029-authenticated-writes-move-to-api-v1.md`

### Updated

- `context/decisions/010-api-paradigm.md` — links the amendment
- `context/decisions/028-api-member-token-alongside-org-key.md` — links the surface this token now covers
- `context/intent/feature-public-api-and-embeds.md` — decision link

## [Embed surface and @playaos/api-client had drifted apart] - 2026-09-11

The PLA-1194 coverage audit turned up four wiring defects between
`services/api/src/routes/embed` and `@playaos/api-client` (PLA-1199). Three were
live; the fourth turned out to be by design.

`client.members.shifts.signup()` called `putEmbed`, sending `PUT
/api/embed/v1/shifts/signup` at a route registered only for `POST` — member
shift signup through the SDK could not work at all. That is the one that
mattered: a member-facing write path, broken end to end, with nothing in
`packages/api-client` exercising it. Fixed to `POST`, and the missing test now
exists.

`embedAdminGivebutter` was declared but never mounted, so its four handlers
404'd and `/admin/settings/{givebutter,givebutter-widgets}` had no working
endpoint. The router and its `portal-data` backing were complete, so it is now
mounted rather than deleted.

`client.admin.applications.history()` had no handler behind it. It was removed
first, then restored `@deprecated` in review: deleting a method from a published
package is a breaking change even when that method never worked. It now
delegates to `GET /api/v1/audit/application-logs?applicationId=`, which returns
the same timeline off the same `application_audit_logs` table on the canonical
surface per ADR-054. `ApplicationEvent.type` widened additively to the audit
action vocabulary (`status_changed` maps to `status_change`), and the
`accessToken` argument is accepted but unused — the v1 surface authenticates
with the org key under the `audit:read` scope.

The fourth, four mounted reads with no `api-client` wrapper (`GET /config`,
`/directory`, `/directory/{memberId}`, `/dues/me`), is left alone:
`@playaos/embed-sdk` wraps all four and they are the widget-facing reads that
SDK exists for.

The root cause was the absent guard. `/api/v1` has had one since PLA-1195; the
embed surface had none, which is how an unmounted router shipped unnoticed. The
new `routes/embed/__tests__/wiring.test.ts` resolves each `app.route()` mount to
its router, extracts that router's own verb registrations, parses every
`buildEmbedUrl` call in `client.ts` back to a (verb, path) pair, and asserts
both directions. It compares **verbs**, not just paths — a path-only check
matches `/shifts/signup` on both sides and sees nothing wrong. Each of the three
defects was re-introduced locally to confirm the guard fails on it.

Also fixed in passing: `services/api/src/lib/logger.ts` had a `biome-ignore`
sitting one line below the `console.*` ternary it was meant to suppress, so it
silently covered the wrong line and three warnings leaked.

### Added

- `services/api/src/routes/embed/__tests__/wiring.test.ts` — mount + SDK/route
  verb parity guard for the embed surface
- `members.shifts` signup/cancel coverage in `packages/api-client/src/client.test.ts`

### Fixed

- `client.members.shifts.signup()` sends `POST`, not `PUT`
- `embedAdminGivebutter` mounted at `/api/embed/v1/admin/givebutter`
- `biome-ignore` placement in `services/api/src/lib/logger.ts`

### Changed

- `client.admin.applications.history()` is `@deprecated` and now delegates to
  `GET /api/v1/audit/application-logs?applicationId=`; its embed handler never
  existed
## [Froze the Waffles route inventory, and it corrected the audit twice] - 2026-09-11

PLA-1194 answered "which domains are reachable over the API". PLA-1176 asks a
narrower question with a harder standard: **every route, with a status**, so
Phases 1-6 execute against a frozen list instead of re-deriving one.
`docs/plans/waffles-feature-freeze.md` carries all 194 rows — 66 admin pages, 27
member pages, 78 API routes, 23 in the other page groups — enumerated with
`git ls-tree -r origin/main` rather than by hand.

Status vocabulary is the ticket's `parity | gap | defer | drop`, because that is
what later phases key on. A second **Basis** column keeps the coverage audit's
finer verdict (the `G1`-`G15` ids, "served", "partial") so the detail is not
flattened into four buckets.

Going route by route corrected the domain-level audit twice:

- **`/admin/sap` is a gap, not parity.** Secure Access Pass allocation is fully
  built in PlayaOS (`packages/db/src/schema/sap.ts`,
  `apps/portal/src/app/admin/sap/`) with no `/api/v1` router. The audit never
  listed it. Filed as **G14**.
- **`/admin/contacts-sync` is a gap.** `apps/portal/src/app/admin/contacts-sync/`
  exists; only `GET /contacts` is published. Filed as **G15**.

The member-page count was also wrong (27, not 31).

A third "correction" in the first draft was itself wrong and Copilot caught it: it
claimed `GET /members/me` does not exist. It does — `services/api/src/routes/v1/members.ts`
declares the `{id}` param as `.or(z.literal("me"))` and `resolveMemberTarget()` maps `me`
to the acting member, both added in PLA-1195. Reverted before merge.

PowerSync and Crowded, which the ticket asked to name as defer/drop rows, are
**not present in waffles-admin at all** — `git grep -i` returns nothing for
either at `cada2f3`. They are recorded as dropped with that evidence rather than
left as open questions.

The freeze also covers the non-portal groups the ticket's wording did not name
(`(public)`, `(auth)`, `(marketing)`, `(embed)`, `(external)`, `oauth/consent`).
The production switch in PLA-1172 has to keep the apply funnel and interview
booking links alive, and neither had a row anywhere before this.

### Added

- `docs/plans/waffles-feature-freeze.md` — 194 rows, one per waffles-admin route

### Fixed

- `docs/plans/waffles-api-coverage.md` — member-page count 31 → 27

## [Dependency security refresh for framework and docs tooling] - 2026-09-11

Raised the workspace's dependency security floor without changing product
behavior. The main runtime surfaces now resolve to patched versions of Next.js,
Hono, Sharp, Sentry, and Tiptap, and the shared `pnpm.overrides` entries now
pin their vulnerable transitive dependencies above the published advisory
thresholds.

`pnpm audit --audit-level moderate` dropped from 17 findings to 3. The only
remaining advisories are inside the Mintlify/Puppeteer docs toolchain
(`extract-zip` and `adm-zip`), where the npm advisory database currently lists
no patched release; runtime and app-path vulnerabilities were cleared.

### Updated

- root, portal, platform, auth app, status app, API service, portal infra, and
  SDK example package manifests to use patched framework/editor/observability
  versions
- root `pnpm.overrides` floors for `next`, `hono`, `sharp`, `qs`, `js-yaml`,
  `fast-uri`, and the Tiptap package family
- root dev tooling to include `unrun`, which `tsdown` now expects at build time
  when loading package config files after a clean install
- `apps/docs/package.json` to the latest available Mintlify release in this
  update cycle

### Notes

- Feature intent files were intentionally unchanged because this was dependency
  maintenance, not a user-facing capability change

---

## [Measured what a camp-facing app can actually reach over the API] - 2026-09-10

Audited waffles-admin's whole surface (66 admin pages, 31 member pages, 78 API
routes, 278 server actions, 472 Supabase call sites) against everything PlayaOS
publishes, and wrote the result up as
[`docs/plans/waffles-api-coverage.md`](../../docs/plans/waffles-api-coverage.md).

The ticket expected the answer to be "which domains are missing from `/api/v1`".
It isn't: the domain axis is nearly solved. The finding is that there are **three
surfaces, not one**. `/api/v1` is read-shaped (61 of 90 operations are GET), and
the admin writes that look missing — member create/update, dues create/update,
org settings, announcements, application transitions, interview scheduling —
already exist on `/api/embed/v1/admin/*` under a different credential (an admin
Supabase JWT rather than the org key). Givebutter looks like it belongs on that
list, but its router is never mounted — see the defects below. The member writes
sit on a third base path, `/api/embed/v1/*`, which is not one contract but four:
`PUT /members/self` and shift signup/cancel take the camp key **plus a required
Supabase JWT**; waiver sign takes an optional PlayaOS token; application submit
is deliberately anonymous on the camp key alone; and `/schedule/{token}` booking
uses a hashed token with no camp key. Six credential contracts across three base
paths — a facade cannot infer the credential from the path, it needs a
per-operation map.

That contradicts ADR-054, which reserves the embed surface for cross-origin
iframe widgets and makes `/api/v1` canonical for first-party consumers. A
server-rendered app would have to hold two credentials and know per operation
which surface owns it — the ambiguity that makes a facade leak. Recommendation
recorded: promote the admin-write surface onto `/api/v1` behind the ADR-086
member token, whose role check is the piece that was missing when those routes
were built. Promoting the admin writes alone narrows the seam without closing
it — the authenticated member writes (`PUT /members/self`, shift signup/cancel)
have to move with them. Waiver sign, application submit and token booking are
deliberately public and stay put: an applicant has no member token yet. So the
target is one credential pair for every *authenticated* operation plus a named
set of public flows, not one pair for everything. *(Superseded by ADR-087: the
exception list is its retained-endpoints table, which also keeps the
authenticated `/directory` and `/dues/me` widgets on the embed surface.)*

Thirteen gaps are specced with proposed endpoints, packing being the largest.
Most are **reachability** gaps — the feature exists, but nothing serves it
under the camp key + member token contract a camp app will hold. Five need real
work behind the endpoint rather than a route promotion: G2 and G3 have no write
implementation at all, G4's `generate-name` has no PlayaOS equivalent, G11 needs
domain extraction, and G12's realtime channels are placeholders. That is
narrower than "unexposed": G1's packing is already published on
`/api/public/packing`, and several gaps have an app-local
`apps/portal/src/app/api/member/*` route behind a portal session, all of it code
to promote rather than code to write again. G4 is the mixed one: its shelter
actions exist, but Waffles' `generate-name` has no PlayaOS equivalent and needs
a port-or-drop call. Two gaps (G4's naming sub-operation, G7's five admin photo
jobs) are deliberately left unspecced for the domain swap to settle. Nine rows have no PlayaOS
implementation — eight with nothing behind them, plus Expo push, where the device API and schema
exist and only the delivery worker is missing — four of which had no ticket; five more — summer camp, gates,
event browsing, the pack organizer and the SheetDB export — turned out to be
implemented but unpublished or only partly ported rather than missing.

Measuring also turned up three live defects plus one parity gap, all on the embed surface: an admin
Givebutter router that is never mounted (so its four handlers 404 through the
SDK); `client.admin.applications.history()` with no handler behind it;
`client.members.shifts.signup()` sending `PUT` to a route registered only for `POST`,
which breaks member shift signup through `@playaos/api-client`; and four mounted
operations with no `@playaos/api-client` wrapper (`GET /config`, `GET /directory`,
`GET /directory/{memberId}`, `GET /dues/me`) — that last one is the parity gap
rather than a defect, since `@playaos/embed-sdk` wraps all four and they are the
widget reads it exists for. PLA-1199 carries three confirmed bugs.
The embed surface has no wiring guard, which is how all four went unnoticed. The verb
mismatch is the worrying one: a member-facing write path with no test in
`packages/api-client` that would have caught it.

### Added

- `docs/plans/waffles-api-coverage.md` — the coverage inventory, gap specs and
  the surface-split recommendation

### Updated

- `context/intent/feature-public-api-and-embeds.md` — reachability acceptance
  criterion and a link to the inventory
---

## [Member-facing /api/v1 routes fail closed without a member token] - 2026-09-10

Adopted the ADR-086 member token across the routes that return or act on one
member's own record (PLA-1195). With an org key alone those endpoints now return
401 instead of the whole camp; with a member token a non-admin member is pinned
to their own `profileId` and an admin may name any member or none. The rule
applied per endpoint was "does it touch one member's private record, and could a
member-facing app call it?" — admin and camp-wide surfaces stay on the org key
so cron, webhooks and batch jobs keep working, each with a one-line note saying
why.

`GET /notifications` gained a `recipientId` filter (the PLA-1194 gap) so it can
be scoped at all. `@playaos/api-client` 0.13.0 carries the token
(`memberToken` option, `client.withMember(token)`), and the exported OpenAPI
spec — stale since 2026-08-17 — was regenerated.

**Breaking** for org-key-only callers of the migrated endpoints. Measured
before shipping: 3 active keys in one org, last used a month ago, no external
consumer.

### Added

- `scopeToMember()`, `canAccessMemberRow()`, `isAdminMember()`,
  `resolveMemberTarget()` in `services/api/src/middleware/member-auth.ts`
  (+ tests). Single-member endpoints accept the id `me`, and a non-admin may
  omit `memberId` (defaults to themselves; an admin omitting it gets 400) —
  `GET /members/me` is the "who am I" call a member-facing app needs
- `recipientId` on `listNotifications`, `referrerId` on `listReferrals`,
  `userId` on `listApplications` in `@playa-os/db`
- `services/api/src/routes/v1/__tests__/member-token-helpers.ts`; new
  `members.test.ts` and `applications.test.ts`; a "member scoping" block with
  the org-key-only 401 case in every migrated router's test file
- `memberToken` / `withMember()` in `@playaos/api-client`; "Member tokens"
  sections in `apps/docs/authentication.mdx`, `apps/docs/sdks/api-client.mdx`
  and the package README

### Updated

- 15 routers migrated to `withApiKeyAndMember()`; 17 org-level routers annotated
- `POST /shifts/{id}/assign`: a non-admin self-signup now runs
  `signUpMemberForShift` (guarded, regular signup) instead of the admin
  force-assign helper, which had stamped it `force_assigned` (Copilot finding)
- `docs/decisions/086-api-member-token-alongside-org-key.md` — Outcomes section
  with the route table and the breaking-change note; mesh entry
  `context/decisions/028-*` and both feature intents updated
- `__tests__/wiring.test.ts` accepts `withApiKeyAndMember()` and requires it
  wherever a router scopes to the member
- `apps/docs/openapi.json` regenerated (`pnpm export-openapi`)

---

## [Member-scoped auth on /api/v1: org key + member token] - 2026-09-10

Decided and built how a member-scoped `/api/v1` call identifies the acting
person when the caller (waffles-admin) authenticates with an org API key. The
key names the org; the member's own Supabase session JWT, sent in
`X-PlayaOS-Member-Token`, names the person; the API resolves the profile by
`(orgId, sub)` — the portal's `requireOrgContext()` resolution. Handlers call
`requireMember(c)`, which fails closed.

The design was forced by a finding: a login-session JWT carries no org claims
(the custom access-token hook only enriches OAuth-client tokens), so nothing can
read the org off the member's token — and the existing, unwired
`authMiddleware` in `services/api` would 401 every real session for that reason.

Additive. The existing 32 routers and `withApiKey()` are untouched; member-facing
routes migrate to `withApiKeyAndMember()` + `requireMember` per domain.

### Added

- `docs/decisions/086-api-member-token-alongside-org-key.md` — ADR
- `context/decisions/028-api-member-token-alongside-org-key.md` — mesh index entry
- `services/api/src/middleware/member-auth.ts` (+ test) — `memberAuth()`,
  `getMember()`, `requireMember()`, `MEMBER_TOKEN_HEADER`
- `getMemberProfileForSupabaseUser()` in `@playa-os/db` (+ test)
- `withApiKeyAndMember()` in `services/api/src/middleware/with-api-key.ts`
- `memberToken` OpenAPI security scheme on `/api/v1`

### Updated

- `services/api/src/middleware/auth.ts` — comment marking `authMiddleware` as
  unwired and unusable for session tokens
- `context/intent/feature-authentication.md`, `feature-public-api-and-embeds.md`
  — link the decision

---

## [Correction: Waffles consumes the public API, not the internal packages] - 2026-09-10

ADR-084 (written earlier the same day) recorded waffles-admin importing
`@playa-os/portal-data` and `@playa-os/db` directly and explicitly rejected the
`/api/v1` route. That was taken from PLA-1179's description and is wrong. The
actual plan is the inverse: waffles-admin gets **no direct Supabase connection**.

waffles-admin stays its own repository and reaches PlayaOS only over published
interfaces — REST `/api/v1` via the published `@playaos/api-client` with a
server-side org API key, login delegated to `auth.playaos.app` with a redirect
back, and the `waffles` token pack on the published `@playaos/ui*` kit. It
imports no `@playa-os/*` package, so the namespace rule holds with no exception
and there is no monorepo move.

The tenant merge itself is unchanged: Waffles rows still land as
`org_id = <waffles>` in the canonical database, so the Phase 0 schema/RLS diff
and the Phase 3 data migration stand as written. Only the access path changes.

Recorded a security consequence to design before Phase 2: an org key acts as the
camp, not the member, so `/api/v1` cannot scope a response to the signed-in user.
Per-member authorization becomes waffles-admin's responsibility and RLS cannot
catch a mistake there.

### Added

- `docs/decisions/085-waffles-consumes-the-public-api.md` — supersedes ADR-084
- `context/decisions/027-waffles-consumes-the-public-api.md` — mesh index entry

### Updated

- `docs/decisions/084-waffles-is-a-first-party-tenant.md` — marked superseded
- `context/decisions/026-waffles-first-party-tenant.md` — marked superseded
- `context/intent/feature-multi-tenancy.md`, `feature-public-api-and-embeds.md` —
  repointed at the current decision

---

## [Fix: gate the queue worker on pending work] - 2026-09-10

`_invoke_queue_worker()` now returns early unless its pgmq queue has messages
readable now (`vt <= now()`). Eleven cron jobs call it on `* * * * *`, so it
was firing ~15,840 HTTP requests a day — 11 queues × 1440 minutes — regardless
of whether there was anything to process. Each one booted the `process-queue`
Edge Function, which called `pgmq_read` back through PostgREST, so an idle
queue still cost a function boot plus a database round trip every minute.

Measured over 24h on the playa-os project: 11,013 function boot/shutdown
cycles, with ~10% of polls already failing to read their own queue (534
`upstream request timeout`, 520 `canceling statement due to statement timeout`)
while Supavisor logged 88 `ECHECKOUTTIMEOUT` and Postgres logged 45
`canceling authentication due to timeout` plus ~3,800 aborted TLS handshakes.
The pooler errors were flat around the clock including the overnight traffic
trough, which is what identified the load as cron-driven rather than
user-driven — the user-visible login failures were collateral.

Queue latency is unchanged: a message enqueued at T was previously picked up by
the next minute's poll, and is now seen by the next minute's readiness check
and dispatched in the same tick.

### Added

- `supabase/migrations/20260910040000_pla1158_gate_queue_worker_on_pending_work.sql`

---

## [Waffles tenant merge: Phase 0 schema diff and tenancy decision] - 2026-09-10

> **Superseded (same day):** the tenancy decision recorded here — internal
> workspace packages, not the API — was wrong and is reversed by the
> "Correction: Waffles consumes the public API" entry above / ADR-085. The
> schema/RLS diff below still stands.

Recorded the stance that waffles-admin joins PlayaOS as a first-party tenant
consuming the internal workspace packages, not as a `pk_live_*` API consumer,
and measured the actual schema/RLS gap between the two live databases.

The diff shrinks the migration considerably: 73 of 102 Waffles tables already
exist by name, 11 of the 29 Waffles-only tables are empty, `bm_occurrences`
(15,149 rows, 93% of the Waffles-only volume) is regenerable derived data, and
`user_profiles` turns out to be an email suppression list that maps onto the
existing `suppressed_addresses`. All 7 shared enums are value-identical except
`dues_type`, where PlayaOS is a strict superset — so no enum coercion is needed.

Also recorded a **NO-GO** on the Phase 3 gate (PLA-1175): the playa-os Supavisor
pooler is still emitting ~88 `ECHECKOUTTIMEOUT`/day 12 days after PLA-1158's fix
deployed, and the migration would move Waffles onto that exact connection path.

### Added

- `docs/decisions/084-waffles-is-a-first-party-tenant.md` — ADR
- `context/decisions/026-waffles-first-party-tenant.md` — mesh index entry
- `docs/plans/waffles-tenant-schema-diff.md` — measured table/enum/RLS/grant diff

### Updated

- `context/intent/feature-multi-tenancy.md` — links the tenancy decision
- `context/intent/feature-public-api-and-embeds.md` — clarifies that the
  published SDK path serves mobile and third parties, not the Waffles web app

---

## [Tests: platform and portal Supabase cookie options] - 2026-09-08

Added regression tests for `getSupabaseCookieOptions` and env key helpers in the
platform and portal apps. Cross-subdomain session cookies are load-bearing for
auth; the platform variant parses URL-shaped base domains and gates the Secure
flag on production vs `.local` HTTP e2e hosts.

### Added

- `apps/platform/src/lib/supabase-env.test.ts`
- `apps/portal/src/lib/supabase-env.test.ts`

---

## [Docs: Crowded integration guide] - 2026-08-31

Documented the current Crowded integration across platform setup, approval-time
contact sync, member-tagged payment URLs, SDK checkout behavior, dues intents,
and batched payment webhooks. Runtime behavior is unchanged; this refresh
captures existing codepaths that were previously scattered across source and an
older design spec.

### Updated

- `docs/guides/crowded-integration.md` — new evergreen developer guide
- `docs/glossary.md` — Crowded terminology and guide link
- `context/intent/feature-dues-and-payments.md` — provider-neutral payment
  wording and Crowded guide link
- `context/intent/feature-membership-lifecycle.md` — accepted-member payment
  guidance reflects provider readiness
- `context/decisions/006-payments-and-dues.md` — current provider split

---

## [CI: Linear release gated by repository variable] - 2026-08-30

Gated the Linear Release workflow behind `LINEAR_RELEASE_ENABLED=true` because
the Linear release sync API fails when the workspace lacks release management.
Product feature intents are unchanged; this is a CI-only workflow behavior fix.

### Updated

- `.github/workflows/linear-release.yml` — skip the paid Linear release sync by
  default unless the repository variable explicitly enables it

---

## [Marketing: /agents page for OpenClaw/Hermes, llms.txt served, AI SEO] - 2026-08-29

Added the agent-harness surface to the marketing site and made the four gifts
discoverable to AI systems. New `/agents` page (grounded in ADR-072): MCP-first
setup for OpenClaw and Hermes with copyable per-harness prompts, the
`playaos/ai-toolkit` GitHub repo (skill pack + `@playaos/cli`) as the non-MCP
path, and a setup FAQ with `FAQPage` JSON-LD. Homepage and `/ai` now mention
the harnesses. `llms.txt` gained a "Four Gifts" section (hosted portal, burner
tools, MCP beta, build-your-own) with canonical URLs, and is now served at
`playaos.app/llms.txt` via a force-static route. AI SEO fixes: sitemap
rebuilt on the marketing origin (`NEXT_PUBLIC_SITE_URL`; it previously listed
platform-console routes on the wrong host) covering all marketing pages,
robots.txt host/sitemap corrected the same way, Organization + WebSite JSON-LD
in the marketing layout, and footer links to `/ai`, `/developers`, `/agents`.

### Updated

- `src/app/(marketing)/agents/page.tsx` — new agent-harness setup page
- `src/app/(marketing)/{page,ai/page}.tsx` — OpenClaw/Hermes mentions + links
- `src/app/llms.txt/route.ts` — serves repo-root `llms.txt` (build-time read)
- `llms.txt` — "The Four Gifts" section for agent discoverability
- `src/app/{sitemap,robots}.ts` — marketing-origin base, full page coverage
- `src/app/(marketing)/layout.tsx` — Organization/WebSite JSON-LD
- `src/components/marketing/marketing-footer.tsx` — AI Beta/Developers/Agents links

---

## [Marketing: third gift for builders — /developers page and homepage door] - 2026-08-29

Added the builders' gift to the marketing site: camps can build a fully custom portal
on PlayaOS rails (typed REST API, `@playaos/{api-client,sdk,react,ui-kit,embed-sdk}`,
hosted infrastructure and database) without using the hosted portal. New `/developers` page
grounded in `apps/docs` (external-camps quickstart, embed widgets, authentication)
with a copyable kickoff prompt that points AI coding agents at docs.playaos.app and
the SDK packages. Homepage "two doors" became three (camps / burners / builders);
header nav gained "Developers"; the shared CTA links the builder gift.

### Updated

- `src/app/(marketing)/developers/page.tsx` — new builders page (stack grid, AI-agent
  kickoff prompt with copy button, three-step start)
- `src/components/marketing/copy-button.tsx` — new client copy-to-clipboard button
- `src/app/(marketing)/page.tsx` — third DoorCard, three-column doors grid, hero and
  ethos copy include the platform gift
- `src/components/marketing/marketing-header.tsx` — "Developers" nav link
- `src/components/marketing/marketing-cta.tsx` — builders line under the dual CTA

---

## [Marketing redesign: gift-first, dual audience; dashboard list layout] - 2026-08-29

Rebuilt the marketing homepage around the gift framing with two equal-weight audiences:
camps (invited to claim a free portal) and burners (free gift-layer tools plus the
MCP/ChatGPT-app beta). Added a `/ai` marketing page describing the AI beta — what the
connector can do, how to join from ChatGPT (developer mode), Claude (custom connector),
and Claude Code, grounded in `docs/connectors/{chatgpt,claude}.md`. The public user
dashboard moved from a card-tile grid to grouped list rows (Gift tools / Your camps /
AI & developer), including a new row linking to `/ai`.

### Updated

- `src/app/(marketing)/page.tsx` — gift hero, "two doors" split (camps vs. burners),
  free-tools grid linking `/packing` `/marketplace` `/events` `/art` `/directory`,
  AI-beta spotlight with example prompts, gift-ethos band
- `src/app/(marketing)/ai/page.tsx` — new AI beta page (capabilities, prompts,
  three-step connect instructions for ChatGPT / Claude / Claude Code)
- `src/components/marketing/marketing-cta.tsx` — dual CTA: free camp portal + AI beta
- `src/components/marketing/marketing-header.tsx` — "AI Beta" nav link
- `src/app/(dashboard)/dashboard/page.tsx` — sectioned list rows instead of tiles

---

## [Restrict MCP widgets to interactive controls] - 2026-08-23

Removed the six ChatGPT Apps SDK widgets that rendered a plain list (events, art, the
packing template, the camp directory, marketplace listings, the BM camp registry) — a
scrollable list of rows is no better as a card than as tool JSON, and `playaos_similar_camps`
/`playaos_similar_events` reused those same list widgets for their compact cards too, so
those lost widget `_meta` as well. All now return plain structured data via `safeHandler`,
matching every other non-widget tool. Only `packingItemWidget` remains — it drives
have/need/nope/packed/camp_has + hide actions via `callTool`, which a list cannot do.
Widget infrastructure (`widgetHtml`, `widgetBootstrap`, dual-mime registration) is unchanged.

### Updated

- `packages/mcp/src/tools/widgets.ts` — `ALL_WIDGETS` now holds only `packingItemWidget`;
  dropped `eventsWidget`/`artWidget`/`packingWidget`/`directoryWidget`/`listingsWidget`/
  `bmCampsWidget` and the now-unused `supabaseAssetOrigin()` + dead shared CSS classes
- `packages/mcp/src/tools/public.ts` — the six list/search tools (plus the two `similar_*`
  tools) use `safeHandler` + `requiredAccountToolMeta()` instead of `safeWidgetHandler`
- `docs/connectors/{chatgpt,claude,README}.md`, `reviewer-test-cases.md`,
  `playaos-public.chatgpt-app.json`, `docs/guides/mcp-packing-tools.md` — widget claims
  narrowed to the one surviving card

---

## [PLA-929: Remove the undeployed workers service] - 2026-08-19

`services/workers` duplicated five scheduled jobs that pg_cron already runs as SQL functions,
on identical schedules, and was never deployed — it described Lambda handlers on EventBridge
while shipping a Railway Dockerfile running node-cron, with no deploy workflow and no start
script. pg_cron is the path that runs: 7/7 daily runs each and 28/28 for the 6-hourly job in
the week to 2026-08-19, no failures. Removed along with `railway.json` and the Railway deploy
doc, plus the CI step that kept it compiling.

### Added
- [Decision: pg_cron SQL functions are the only scheduled-job path](../decisions/025-pg-cron-scheduled-jobs.md) → [ADR-083](../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md)

### Updated
- [Pattern: Background Queue Work](../knowledge/patterns/background-queue-work.md)

## [PLA-924: Audit RLS from a database snapshot] - 2026-08-19

The RLS audit reads `supabase/rls-snapshot.json`, generated from the database, instead of
regex-parsing migrations. The effective policy set is computed (a catalog-driven loop enables
RLS, 80 `DROP POLICY` statements retract earlier `CREATE`s, publication membership is set
outside migrations), so no parser could model it — and the old one had drifted: it saw 67 of
144 RLS-enabled tables and passed regardless. A runtime check fails if the snapshot drifts
from a freshly migrated database.

Surfaced by the reconciliation: nine stale `KNOWN_MISSING_RLS` suppressions (all nine tables
do have RLS), six intentional deny-all tables now recorded as such, and `email_logs` declared
admin-only while governed by an org-wide policy (latent, unreachable today — PLA-1147).

### Added
- [Decision: RLS is audited from a database snapshot](../decisions/024-rls-snapshot-audit.md) → [ADR-082](../../docs/decisions/082-rls-audited-from-a-database-snapshot.md)

### Updated
- [Feature: Multi-Tenancy and Org Context](../intent/feature-multi-tenancy.md)
- [Decision: Browser-Reachable RLS Keys on sub](../decisions/015-browser-session-rls.md)

## [PLA-1130: Verify Givebutter refunds before recording them locally] - 2026-08-18

The portal refund dialog cannot write a local refund against a Givebutter
payment unless Givebutter already shows a refunded line. Reconciliation
detects the reverse mismatch (local refunded, Givebutter not) without
auto-correcting.

### Added
- [Decision: Givebutter is the ledger of record for refunds](../decisions/023-givebutter-refund-ledger.md) → [ADR-081](../../docs/decisions/081-givebutter-refund-ledger-of-record.md)

### Updated
- [Feature: Dues and Payments](../intent/feature-dues-and-payments.md)
- [Decision: Payments and Dues Approach](../decisions/006-payments-and-dues.md)

## [PLA-1071: Portal packing uses the composed list] - 2026-08-18

Member and admin packing read `getResolvedPackingList` and write `packing_item_status`.
Member notes live on that status row (not on item notes). Custom items become personal
adds. The old member packing tables stay until a verified drop.
Member packing PATCH takes `slug` in the JSON body and DELETE takes `?slug=`;
status writes reject slugs that are not on the composed list.

### Added
- [Decision: Member packing notes live on packing_item_status](../decisions/022-packing-status-member-notes.md) → [ADR-080](../../docs/decisions/080-packing-status-member-notes.md)

### Updated
- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Decision: Packing status includes camp_has](../decisions/016-packing-status-camp-has.md)

## [PLA-1032: Camp services are a real org-scoped table] - 2026-08-18

Configurable camp services existed as a settings page over a table that was never
migrated. `camp_services` is now org-scoped with SELECT-only RLS; shift types can
be linked to a service. Feature intents updated (logistics + shifts).

### Added
- [Decision: Camp services are org-scoped](../decisions/021-camp-services.md) → [ADR-079](../../docs/decisions/079-camp-services-org-scoped.md)

### Updated
- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Feature: Shifts and Labor](../intent/feature-shifts-and-labor.md)

## [PLA-1079: Keep admin meetings usable if the list stream aborts] - 2026-08-18

`/admin/meetings` with an active camp year could briefly show Create Meeting and
then swap to Next's "This page couldn’t load" (React: destination stream closed
early). The create form now streams independently of stats/list queries; a list
failure stays an inline error. Feature intent unchanged (meetings RSVPs already
specified).

### Updated

- [Feature: Shifts and Labor](../intent/feature-shifts-and-labor.md) — unchanged (reliability, not a new capability)

## [PLA-1065: Drop in-app-browser webkit.messageHandlers Sentry noise] - 2026-08-18

Instagram/Facebook iOS in-app browsers throw
`TypeError: undefined is not an object (evaluating 'window.webkit.messageHandlers')`.
That is native-bridge script, not app code. The marketing client already had a `beforeSend` filter set; the portal client
had none. Both now drop this pattern (and the portal gained the rest of the marketing
filter set). Sentry MCP was unavailable in this environment, so both surfaces were
updated rather than guessing which project the live events land on. Feature intent
unchanged (observability, not a product capability).

### Added

- `webkit.messageHandlers` to the client `beforeSend` ignore list
- Portal client `beforeSend` (ported from marketing)

### Updated

- `src/instrumentation-client.ts`
- `apps/portal/sentry.client.config.ts`

## [PLA-1118: Collapse logistics drill tables and add sticky section index] - 2026-08-18

The logistics dashboard (`/admin/logistics`) is now a short summary plus collapsed drill
tables. A sticky in-page index jumps to each section and shows alert counts (travel-date
gaps + ticket gaps on Overview; overcrowded shelters on Shelters). Following an index
link opens that section (including when the hash changes after load). Shelters with an
unknown occupancy cap are not counted as overcrowded. The `/admin/dashboard` hub stays
tile-only (PLA-229/302) — it no longer has inline drill tables to collapse.

### Added

- Collapsible drill sections (census, RV, shelters, t-shirts, dietary) closed by default
- Sticky “On this page” index with per-section alert badges

### Updated

- [Feature: Reporting and Audit](../intent/feature-reporting-and-audit.md)
- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)

## [PLA-1111–1117: Finish Developer Platform API/SDK gaps] - 2026-08-18

Closed the remaining REST + api-client + MCP gaps on PlayaOS Developer Platform:
public gift-layer routes for my listings / BM camps / stats / similar / my camps /
packing sources and status; `/api/v1/groups`; client methods for contacts,
notifications, payments list, accounts, documents, shelters, bikes, tags, and
groups; org-key MCP list/get/create tools for tags, groups, documents, shelters,
and bikes.

Review follow-up: `playaos_get_bike` takes UUID `id` (not overloaded `bikeId`);
`MemberGroup` matches the OpenAPI group summary; `groups.get` is typed as a roster;
packing `POST /items/status` 400s as `Invalid payload`; `/camps/mine` omits
`isPlatformAdmin`; `GET /groups/{id}` 404s when the group is missing.

### Added

- `GET /api/public/marketplace/mine`, `/playa/camps`, `/playa/stats`,
  `/playa/similar/{camps,events}`, `/camps/mine`
- packing `GET /sources`, `POST /sources/join|leave`, `GET /mine`, `POST /items/status`
- `GET/POST /api/v1/groups` and `GET /api/v1/groups/{id}`
- `@playaos/api-client` namespaces: contacts, notifications, accounts, documents,
  shelters, bikes, tags, groups; `payments.list`

## [PLA-156: Subtle motion on dashboard, cards, modals, toasts, buttons] - 2026-08-18

Named CSS motion variants (`staggerContainer`, `staggerItem`, `cardHover`, `scaleIn`,
`slideUp`, `buttonPress`) applied to admin/member dashboard stat tiles, directory and
shift cards, DaisyUI modal enter, toasts, and primary buttons. CSS-first per ADR-039 —
no `motion/react`. Feature intent unchanged (polish, not a new capability).

### Added

- `packages/ui-kit/src/motion/variants.ts`
- `src/lib/motion/variants.ts` (ticket path, re-exports the kit)
- `context/knowledge/patterns/css-motion-variants.md`

### Updated

- Admin `DashboardHub` + member status cards (stagger + card lift)
- `DirectoryProfileCard`, available-shift rows, primary `Button`, toast enter
- Portal + root globals: stagger keyframes, modal `@starting-style`, reduced-motion

## [PLA-1109: REST routes for export, reports, audit] - 2026-08-17

Added `/api/v1/export/{members,shifts}`, `/api/v1/reports/dashboard`, and
`/api/v1/audit/{application-logs,email-logs,webhook-logs}` — closes the PLAYAAI-11
gap for export, reports, and audit. Settings already live on `GET /org` (`org:read`);
dashboard metrics are `/reports/dashboard` (`reports:read`). New scopes: `audit:read`,
`reports:read`, `export:read`.

### Added

- `packages/db/src/queries/{audit,dashboard}.ts`
- `services/api/src/routes/v1/{audit,reports,export}.ts`
- matching scopes in `API_KEY_SCOPES`

### Updated

- `services/api/src/routes/v1/index.ts` — mounted the three new routers
- `services/api/src/routes/v1/__tests__/wiring.test.ts` — added them to the guard list
- `context/intent/feature-public-api-and-embeds.md` — PLA-1109 acceptance

## [PLA-1108: Drive is not exposed on the public REST API] - 2026-08-17

Documents/content already had `/api/v1/documents`. Drive is **not** added: portal Drive
is a per-admin personal Google OAuth connection, API keys have no user identity, and the
org Google connection is camp-calendar only (ADR-027). Documented in OpenAPI `info` + a
Drive tag so PLAYAAI-7 can treat this as a closed gap rather than a missing route.

### Added

- OpenAPI Drive tag + info-description note (`services/api/src/routes/v1/index.ts`)
- Spec guard `services/api/src/routes/v1/__tests__/openapi-drive.test.ts`
- Anti-pattern `context/knowledge/anti-patterns/personal-oauth-via-org-api-key.md`

### Updated

- `context/intent/feature-public-api-and-embeds.md` — PLA-1108 acceptance
- `apps/docs/openapi.json` — exported description/tag

## [PLA-1107: REST routes for logistics + vehicle passes] - 2026-08-16

Added `/api/v1/logistics/summary`, `/api/v1/logistics/headcount`, `/api/v1/logistics/unsure-dates`,
and `/api/v1/vehicle-passes` (list/get) to the public REST API — closes the remaining PLAYAAI-9
gap (shelters/bikes already had routes). New scopes: `logistics:read`, `vehicle-passes:read`.
Read-only.

### Added

- `packages/db/src/queries/logistics.ts` — `getLogisticsSummary()` / `listDailyHeadcount()` / `listUnsureDateMembers()`
- `packages/db/src/queries/vehicle-passes.ts` — `listVehiclePasses()` / `getVehiclePassById()`
- `services/api/src/routes/v1/{logistics,vehicle-passes}.ts`

### Updated

- `services/api/src/routes/v1/index.ts` — mounted the two new routers
- `services/api/src/routes/v1/__tests__/wiring.test.ts` — added them to the guard list

## [PLA-1106: REST routes for vendors, tickets, scholarships, meetings] - 2026-08-16

Added `/api/v1/vendors`, `/api/v1/tickets`, `/api/v1/scholarships`, `/api/v1/meetings`,
and `/api/v1/onboarding/{checklist,progress}` to the public REST API — closes the
PLAYAAI-10 gap for vendors, tickets, scholarships, meetings, and onboarding.
New scopes: `vendors:read`, `tickets:read`, `scholarships:read`, `meetings:read`,
`onboarding:read`. Read-only.

### Added

- `packages/db/src/queries/{vendors,tickets,scholarships,meetings,onboarding}.ts`
- `services/api/src/routes/v1/{vendors,tickets,scholarships,meetings,onboarding}.ts`
- matching scopes in `API_KEY_SCOPES`

### Updated

- `services/api/src/routes/v1/index.ts` — mounted the five new routers
- `services/api/src/routes/v1/__tests__/wiring.test.ts` — added them to the guard list

## [PLA-1105: REST routes for budget + bookkeeping] - 2026-08-16

Added `/api/v1/budget/items` (list/get) and `/api/v1/bookkeeping/summary` (dues revenue,
budget, vendor spend, member count rollup for a camp year) to the public REST API —
closes the finance gap blocking ai-toolkit parity (PLAYAAI-3; dues/payments were already
covered). New scopes: `budget:read`, `bookkeeping:read`.

### Added

- `packages/db/src/queries/budget.ts` — `listBudgetItems()` / `getBudgetItemById()`
- `packages/db/src/queries/finance-summary.ts` — `getYearFinanceSummary()`, a `@playa-os/db`
  port of `portal-data`'s `getYearFinancialSummary` (services/api routes go through
  `@playa-os/db`, not `portal-data` — see CLAUDE.md)
- `services/api/src/routes/v1/{budget,bookkeeping}.ts` — OpenAPI-documented routes, `withApiKey()`-wired
- `budget:read` / `bookkeeping:read` in `API_KEY_SCOPES` (`packages/db/src/api-keys.ts`)

### Updated

- `services/api/src/routes/v1/index.ts` — mounted the two new routers
- `services/api/src/routes/v1/__tests__/wiring.test.ts` — added both routers to the guard list

## [PLA-1103: REST routes for camp tasks + check-in] - 2026-08-15

Added `/api/v1/tasks` (list/get) and `/api/v1/checkins` (list/check-in/check-out) to the
public REST API, closing the last gap blocking ai-toolkit scheduling parity (PLAYAAI-4).
New scopes: `tasks:read`, `checkins:read`, `checkins:write`.

### Added

- `packages/db/src/queries/tasks.ts` — `listTasks()` / `getTaskById()`
- `packages/db/src/queries/checkins.ts` — `listCheckins()` / `checkInMember()` / `checkOutMember()`
- `services/api/src/routes/v1/{tasks,checkins}.ts` — OpenAPI-documented routes, `withApiKey()`-wired
- `tasks:read` / `checkins:read` / `checkins:write` in `API_KEY_SCOPES` (`packages/db/src/api-keys.ts`)

### Updated

- `services/api/src/routes/v1/index.ts` — mounted the two new routers
- `services/api/src/routes/v1/__tests__/wiring.test.ts` — added both routers to the guard list

## [PLA-1104: REST routes for kitchen + inventory] - 2026-08-15

Added `/api/v1/kitchen/menu-items` (list/get, with ingredients) and `/api/v1/inventory/items`
(list/get, with storage location) to the public REST API — closes the kitchen/inventory gap
blocking ai-toolkit camp-logistics parity (PLAYAAI-5; packing list was already covered).
New scopes: `kitchen:read`, `inventory:read`. Read-only, matching the acceptance criteria.

### Added

- `packages/db/src/queries/kitchen.ts` — `listMenuItems()` / `getMenuItemById()`
- `packages/db/src/queries/inventory.ts` — `listInventoryItems()` / `getInventoryItemById()`
- `services/api/src/routes/v1/{kitchen,inventory}.ts` — OpenAPI-documented routes, `withApiKey()`-wired
- `kitchen:read` / `inventory:read` in `API_KEY_SCOPES` (`packages/db/src/api-keys.ts`)

### Updated

- `services/api/src/routes/v1/index.ts` — mounted the two new routers
- `services/api/src/routes/v1/__tests__/wiring.test.ts` — added both routers to the guard list

## [PLA-1127: drop profiles.admin_title, finish PLA-88 cutover] - 2026-08-14

`profiles.admin_title` (free-text, self-edited on the member's own profile) is gone —
every reader now computes a comma-joined label from `admin_teams`/`admin_team_members`
(shipped earlier under PLA-88) for the org's active year, keeping the same `adminTitle:
string | null` field name/shape at every consumer (directory, gates, admin/member APIs,
`packages/embed-sdk`, `services/api/src/routes/embed/directory.ts`) — no public contract
changes. See ADR-078 for the full rationale, including why the field name was kept.

Self-editing the title from the member's own profile form is removed entirely — team
assignment is admin-only via `/admin/settings/teams` (any admin can assign themselves,
so this isn't a net loss of self-service, just relocated). The "admin setup" gate's
requirement changed from "title set" to "assigned to a team", with its action link
repointed to `/admin/settings/teams`.

### Added

- `packages/db/src/queries/admin-teams.ts` — `getAdminTeamNamesByProfile()` /
  `formatAdminTeamLabel()`, the shared query+formatter every consumer now goes through
- `docs/decisions/078-admin-title-drop-favor-admin-teams.md`
- Migration: `20260814010000_pla1127_drop_admin_title.sql` (drops + recreates
  `member_current_year`, which selected the column, then drops `profiles.admin_title`)

### Updated

- `packages/db/src/schema/{profiles,views}.ts` — column + view definition drop
- `packages/db/src/queries/profiles.ts` — `listDirectoryProfiles` /
  `getDirectoryMemberDetail` compute `adminTitle` post-query instead of selecting the column
- `packages/portal-data/src/gates/{index,server,bulk}.ts` — admin gate now checks team
  assignment; `bulk.ts`'s raw SQL gained a `LEFT JOIN LATERAL` `string_agg` subquery
- Portal directory pages/routes, `/api/member/profile`, `/api/admin/members/[id]`,
  `/api/member/gates` — all read the computed label instead of the column
- `apps/portal/src/app/member/profile/{profile-form,actions,profile-transforms}.tsx` —
  self-edit field and its validation removed; `ProfileForm` gained a read-only
  `adminTeamLabel` prop for the directory preview
- `apps/portal/src/app/admin/members/actions.ts` — `updateProfileFull` dropped
  `admin_title` (dead plumbing — no admin/members UI ever exposed it as editable)

## [PLA-86: task status simplification + shopping list] - 2026-08-12

Task status model collapsed from 5 states to 3 (`open`/`completed`/`cancelled`); `blocked`
is no longer a stored status — it's a computed badge derived from unmet dependencies while
the task stays `open`. Added `tasks.start_date` (nullable, soft-scheduling only) with a
"Future" section on the tasks list for tasks whose start date hasn't arrived yet. New
`shopping_items` table for procurement tracking (`/admin/shopping`), with a one-click
convert-to-inventory flow (creates a pre-filled `inventory_items` row against a
lazily-created "Unassigned" default location, or links an existing item).

### Added

- `packages/db/src/schema/shopping.ts` — `shoppingItems` table, admin-only org-scoped RLS
  (same `write_admin` idiom as `givebutter_integrations` / `outbound_webhook_endpoints`)
- `apps/portal/src/app/admin/shopping/` — page, actions, client list UI
- `apps/portal/src/app/admin/inventory/recently-purchased.tsx` — unlinked purchased
  shopping items surfaced on the inventory page
- Migrations: `20260812210000_pla_86_task_status_simplification.sql`,
  `20260812210100_pla_86_shopping_items.sql`

### Updated

- `packages/db/src/schema/{enums,tasks,views}.ts` — `task_status` enum 5→3 values,
  `tasks.start_date`, `tasks_by_team` view columns collapse to open/completed/cancelled
- `packages/portal-data/src/contracts/tasks.ts` — `TASK_STATUS_TRANSITIONS` simplified to
  `open ↔ completed`, `open → cancelled`; dropped the `not_started` special-casing from
  `canCompleteTask`/`assertCanComplete`
- `packages/portal-data/src/tasks/task-status-contract.ts` — removed the
  `not_started → in_progress` dependency-gate block (no longer a state transition)
- `apps/portal/src/app/admin/tasks/**` — checkbox is a direct `open ↔ completed` flip;
  blocked badge computed from `areDependenciesMet` against unmet deps, not a stored status

## [PLA-1084: ADR-077 Phase 4 RSC admin read fallback] - 2026-08-11

Auth denials on RSC-awaited admin reads return empty/null instead of a Next.js 500.
Mutations still throw / use `withErrorHandling`.

### Added

- `packages/portal-infra/src/errors/admin-read.ts` — `adminReadOrFallback`

### Updated

- Applications reads: `getApplications`, `checkCapacity`, `getApprovedCount`,
  `getAdminUsers`, `getActiveInterviewers`, `getActiveInterviewerCount`
- `getCampCalendarConfig`, `getProfileById`, `getProfileEditHistory`
- Accounts page: degrade failed `getAccountCounts` instead of throwing

## [PLA-1083: ADR-077 Phase 5 transitive admin action auth CI] - 2026-08-11

Same-file BFS vitest guard: every `export async function` under admin `*actions*.ts`
must reach `requireAdminContext` / `requireFullAdminContext` / `hasAdminRole` (or a
local `requireFinance*` helper). `requireOrgContext` alone does not pass. Allowlist
starts empty; stack includes Phases 1–3 so the scan is green.

### Added

- `apps/portal/src/__tests__/admin-action-auth-guard.test.ts`
- `apps/portal/src/__tests__/admin-action-auth-allowlist.ts`

### Still open (ADR-077)

- Phase 4: RSC read degraded Result vs throwing Forbidden

---

## [ADR-077: admin server action authorization] - 2026-08-12

Authorization for admin Server Actions belongs in the action (layout/middleware
are not enough). Three tiers via existing portal-auth helpers; remediation
sequenced by severity. Docs only — Phase 1 code is follow-up.

### Added

- `docs/decisions/077-admin-server-action-authorization.md`
- `context/decisions/020-admin-server-action-authorization.md`
- `docs/superpowers/specs/2026-08-12-admin-action-authorization-design.md`

### Updated

- `feature-authentication.md`, `patterns/server-action-authorization.md`

## [ADR-076: SELECT-only write REVOKEs] - 2026-08-12

PLA-1056 parity of waffles #580: PlayaOS never had the three buggy PERMISSIVE
write policies. Harden `shift_signups` / `shelter_assignments` / `push_queue` by
revoking client DML grants so they match SELECT-only + `dbAdmin` writes.

### Added

- Migration `20260812010000_pla1056_revoke_client_writes_select_only.sql`
- Runtime suite `rls-select-only-writes.integration.test.ts`
- `docs/decisions/076-select-only-write-revokes.md`, `context/decisions/019-select-only-write-revokes.md`

### Updated

- `scripts/test-rls.sh` — include the new suite
- `feature-authentication.md` — link the decision

## [PLA-1057: gate admin member privilege mutations] - 2026-08-11

`requireFullAdminContext` for admin member directory actions; super_admin required
to grant or demote admin-conferring roles (parity with waffles-admin #579). Scoped
`adminRoles`-only callers can no longer promote themselves via server actions.

### Added

- `requireFullAdminContext()` in `@playa-os/portal-auth`

### Updated

- `apps/portal/src/app/admin/members/actions.ts` + API `PATCH update_role`
- `feature-authentication.md` acceptance

### Related

- PLA-1070 remains for org-wide admin action authorization inventory

## [PLA-1075: apply refuses established accounts] - 2026-08-12

Anonymous embed `POST /api/embed/v1/applications` already rejected non-applicant
profiles (#1361). Hardened the insert-race fallback to re-check role/status
before writing, shared `isSubmittableApplicant`, and expanded denial tests.
Waffles #583 draft/getDraft surfaces do not exist in PlayaOS.

### Updated

- `services/api/src/routes/embed/applications.ts` + tests
- `feature-membership-lifecycle.md`, `feature-public-api-and-embeds.md`

## [ADR-075: block privilege self-escalation] - 2026-08-11

Members cannot escalate via PostgREST UPDATE on `profiles` privilege columns.
BEFORE UPDATE trigger is load-bearing; column REVOKE is a second layer.

### Added

- Migration `20260811200000_pla1058_block_privilege_self_escalation.sql`
- Runtime suite `rls-privilege-escalation.integration.test.ts` (wired into `pnpm test:rls`)
- `docs/decisions/075-block-privilege-self-escalation.md`, `context/decisions/018-block-privilege-self-escalation.md`

### Updated

- `feature-authentication.md` — acceptance for privilege-column lock
- `015-browser-session-rls.md` — related link to ADR-075

## [PLA-1081: ADR-077 Phase 2 verify + document download gate] - 2026-08-11

Helper-aware scan of ADR-077 §3.2 “ungated” money/settings exports: scholarships,
vendors, fees, add-ons, commitments, Givebutter `saveApiKey`, and bookkeeping
year lifecycle already call local `requireFinance*` / `requireFinanceAdminContext`
helpers (static inventory false positives). Phase 2 code change is the real hole
found during verification: admin `getDocumentDownloadUrl` had no auth.

### Verified helper-gated (§3.2 — no churn)

- Scholarships → `requireFinanceAdminContext` (+ form wrappers call gated siblings)
- Vendors → `requireFinanceAdminContext`
- Fees / add-ons / commitments → `requireFinanceContext`
- Givebutter `saveApiKey` → `requireFinanceContext`
- Bookkeeping `activateYear` / `closeYear` → `requireFinanceAdminContext`

### Updated

- `apps/portal/src/app/admin/documents/actions.ts` — `requireAdminContext` before signed URL
- Remediation checklist tick for Phase 2 awaits merge of docs PR #1815 (commented there)

### Deferred to Phase 3

- `getTemplateVariables`, `sendWelcomeBroadcast` (stub), allowlisted transitive wrappers
  → [PLA-1082](https://linear.app/feelingmindful/issue/PLA-1082)

## [PLA-1080: gate admin applications/payments Server Actions] - 2026-08-11

ADR-077 Phase 1: admin Server Actions that used only `requireOrgContext()` (any org
member) while writing via `dbAdmin` now call `requireAdminContext()`. Payments also
require `hasAdminRole("finance")`, matching the payments page. Super-admin checks on
auth/cron/queues/camp-calendar stay on top of the admin baseline.

### Updated

- `apps/portal/src/app/admin/{applications,payments}/actions.ts`
- `apps/portal/src/app/admin/settings/{auth,cron,queues}/actions.ts`
- `apps/portal/src/app/admin/settings/integrations/camp-calendar-actions.ts`
- `context/knowledge/patterns/server-action-authorization.md` — admin example uses
  `requireAdminContext`
- `packages/portal-data/package.json` — export `./webhooks/*` (unblocks applications
  action vitest resolution)

### Added

- `apps/portal/src/app/admin/payments/actions.test.ts` — finance denial + admin gate

Note: remediation checklist tick for Phase 1 lives in open PR #1815 (ADR-077 docs);
update that checklist when #1815 merges.

## [PLA-1082: ADR-077 Phase 3 leftover admin action gates] - 2026-08-11

Gate remaining ungated admin exports from Phase 2 deferral. Transitive wrappers
(`exportAllPackets`, scholarship `*FromForm` / `markScholarshipExpired`,
`dismissOnboardingAction`) stay allowlisted for Phase 5 CI — they call gated siblings.

### Updated

- `content/emails/actions.ts` — `getTemplateVariables` → `requireAdminContext`
- `members/import-actions.ts` — `sendWelcomeBroadcast` → `requireAdminContext`
- Remediation Phase 3 tick awaits docs PR #1815 merge

### Still open (ADR-077)

- Phase 4: RSC read degraded Result vs throwing Forbidden
- Phase 5: transitive CI guard

---

## [ADR-074: packing item placements] - 2026-08-11

Account-scoped containers + slug-keyed placement for MCP / public packing API. Place sets
status `packed`; unpack sets `have`. Capacity remains descriptive.

### Added

- `packing_item_placements` table + helpers; MCP container/pack tools; `/api/public/packing` container/placement routes
- `docs/decisions/074-packing-item-placements.md`, `context/decisions/017-packing-item-placements.md`

### Updated

- `feature-ai-agent-access.md`, `feature-camp-logistics.md`, `011-mcp-agent-access.md`
- MCP packing developer guide + connector descriptors

---

## [Context Mesh hard gates + camp_has mesh backfill] - 2026-08-11

ADR-073 / #1808 initially updated decision index + changelog only (feature intents and links
stale). Tightened agent rules so that failure mode is harder to repeat.

### Updated

- `.cursor/rules/context-mesh.mdc` — load-before + done/PR hard gates; path→feature map
- `context/AGENTS.md`, `CLAUDE.md`, `.context-mesh-framework.md` — same obligations
- `feature-camp-logistics.md`, `feature-ai-agent-access.md` — camp_has acceptance + links
- `decisions/011-mcp-agent-access.md`, `016-packing-status-camp-has.md` — bidirectional links

### Added

- `knowledge/anti-patterns/normalize-collapses-restored-enum.md`
- `agents/context-mesh-hooks.md` — tracked install for local hookify warns

---

## [ADR-073: restore packing status camp_has] - 2026-08-11

MCP packing tools and portal packing could not mark “camp provides this.” ADR-036 had
collapsed `camp_has` into `have`.

### Updated

- Status enum — `have | need | nope | packed | camp_has` on `packing_item_status` + legacy member packing tables
- MCP — `playaos_set_packing_item_status`, item widget actions/labels, connector docs
- Portal member packing — status controls, progress treats `camp_has` as ready
- Docs — ADR-073; ADR-036 marked superseded in part

---

## [PLA-1078: stabilize nightly Playwright after suite re-home] - 2026-08-10

Nightly e2e after #1802 was green on Chromium install but red on assertions:
apply wizard step 0, missing active camp year, Sign Out / hamburger selectors,
member attendance gate, and ForbiddenError on member→admin.

### Updated

- E2E seed — active `camp_years` + attending `member_camp_years` for e2e users
  (profile/transport/shelter fields complete enough to clear member gates)
- Apply / anonymous specs — assert "Before you apply" / Next, not email form
- Admin shell smoke — UserMenu Sign Out; button hamburger
- Member shell smoke — storage-state auth; gate test clears attendance via REST
- Admin kit smoke — drop `authenticateAs("admin")` so storage-state session sticks
- Meetings kit smoke — skipped pending PLA-1079 (RSC stream abort with active year)
- Auth fixtures cookie domain — `.playaos.local` / `.playaos.app` (not localhost)
- Admin layout — `ForbiddenError` → redirect `/member/dashboard`

---

## [PLA-1031: document MCP widget host portability] - 2026-08-10

Dual-mime widget registration (skybridge + mcp-app) and the portable bridge already
shipped; connector docs still implied Claude got the same cards as ChatGPT.

### Updated

- `docs/connectors/{chatgpt,claude,README}.md` — host matrix; Claude = tools only
- `chatgpt.md` tool table — `playaos_list_bm_camps` (+ stats/similar rows)
- `packages/mcp/src/tools/widgets.ts` file comment — non-circular host constraints

---

## [Auth: Turnstile on password login + quieter Sentry] - 2026-08-10

PLA-1062 parity with waffles-admin: Cloudflare Turnstile on password sign-in,
expected auth failures logged as warnings (no email in Sentry extras).

### Added

- `apps/auth` TurnstileWidget + `supabase-auth-errors` classifiers
- Captcha token forwarded via `signInWithPassword({ options: { captchaToken } })`

### Updated

- Password failures: invalid credentials / captcha / rate-limit → `captureMessage`
  warning; unexpected faults still `captureException`
- `.env.example` documents `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (Dashboard captcha must
  be enabled for enforcement)

---

## [MCP packing tools developer guide] - 2026-08-10

Documented the account-scoped MCP packing workflow after the single-item
interactive card tools landed. The guide covers tool surfaces, auth/write
guards, composed packing-list layers, widget registration, connector manifest
sync, and common maintainer pitfalls.

### Added

- `docs/guides/mcp-packing-tools.md`

### Updated

- `docs/connectors/README.md` — maintainer link to the guide
- `context/intent/feature-ai-agent-access.md` — guide link
- `context/intent/feature-camp-logistics.md` — guide link

---

## [E2E babysit: review nits + .local cookies + multi-app asserts] - 2026-08-10

PR #1802 review threads + nightly failures from Secure cookies on HTTP
`*.playaos.local` and Caddy-only / marketing-baseURL assumptions.

### Updated

- `apps/auth` + `apps/platform` cookie options — `.local` domain without Secure
- `e2e/config.ts` — PLATFORM_BASE_URL HTTPS fallback matches PLATFORM_HOST_BASE_URL
- AUTH_APP_URL trailing-slash trim (platform + portal)
- `apps/auth/next.config.ts` — allowedDevOrigins for playaos.local
- Specs: skip Caddy host redirects in LOCAL_APPS; portal URLs for apply/booking;
  signed-in `/login` asserts bounce to auth app

---

## [E2E CI: start production apps before Playwright] - 2026-08-10

Playwright `webServer` timed out at 180s starting five `next dev` processes
in parallel. CI now builds all apps, starts them with `next start`, waits for
ports, then runs Playwright with `PLAYWRIGHT_REUSE_SERVERS=1`.

### Updated

- `.github/workflows/e2e.yml` — build+start apps; reuse servers in Playwright
- `playwright.config.ts` — skip webServer when PLAYWRIGHT_REUSE_SERVERS=1

---

## [E2E suite re-home for extracted apps] - 2026-08-10

Nightly e2e after #1799: Chromium works, seed works, but specs still assumed a
monolith on :3000 and `https://*.playaos.local` via Caddy. CI now starts
marketing/portal/platform/auth/api, maps `*.playaos.local` → 127.0.0.1 in
Chromium, passes `DATABASE_URL` from `supabase status`, and points login/apply
at auth (:3002) / portal (:3001).

### Updated

- `.github/workflows/e2e.yml` — supabase env into test run; 60m timeout
- `playwright.config.ts` — multi webServer + host-resolver-rules
- `e2e/config.ts` — LOCAL_APPS HTTP port URLs; AUTH_BASE_URL
- `apps/platform/.../auth-app-url.ts`, `apps/portal/.../login-redirect.ts` — `AUTH_APP_URL` override
- `e2e/{login,apply,user-flows/anonymous}.public.spec.ts` + login page object

---

## [E2E nightly: runner image has Playwright OS deps] - 2026-08-10

Self-hosted runner image now includes Chromium shared libs (`libatk`, etc.), so
e2e installs browser binaries only (no `--with-deps` / nested Playwright
container). Still point at `supabase/config.toml` api.port **64321** and
`supabase stop` before start to avoid leftover-stack `db reset` flakes.

### Updated

- `.github/workflows/e2e.yml` — host Playwright; stop-before-start; port 64321
- `playwright.config.ts` — local Supabase URL default → `:64321`

---

## [E2E nightly: drop Playwright --with-deps] - 2026-08-10

First PLA-1046 nightly (`schedule` run 31364272860) failed at "Install Playwright
browsers": `--with-deps` requires `sudo apt-get`, and the self-hosted runner's
`/usr/bin/sudo` is not setuid-root. Install Chromium binaries only; OS libs stay
on the runner image.

### Updated

- `.github/workflows/e2e.yml` — `playwright install chromium` (no `--with-deps`)

---

## [Payments and dues admin UX + tier gate] - 2026-08-10

Closed Linear project “Payments and dues: refunds, stats, and UX”. Remaining gaps:
explicit tier before pay (PLA-218), revenue-table sort (PLA-217), dues-type detail
modal (PLA-215), and admin dues tabs + member search (PLA-818). Attendance stats
(PLA-227) were already live via PLA-792.

### Updated

- `apps/portal/src/app/member/pay-dues/{select-dues-widget-id,pay-dues-client}.*`
- `apps/portal/src/app/admin/dues/page.tsx` + new tabs/revenue/modal helpers
- `context/intent/feature-dues-and-payments.md` — acceptance criteria checked

---

## [Accounts and members mobile layout] - 2026-08-09

PLA-39 (parity with waffles-admin #133 / `936d8fc4`): usable mobile layouts for
admin Accounts (Needs Attention + Orphans card views) and Members (stacked filters,
responsive column hiding, action-menu overflow).

### Updated

- `apps/portal/.../accounts/{accounts-tabs,needs-attention-tab,orphans-tab}.tsx`
- `apps/portal/.../members/{members-table,members-filters,members-columns}.tsx`
- `packages/portal-ui/src/data-table/{data-table,draggable-row}.tsx` + `get-meta-class-name.ts`

---

## [E2E nightly, not a PR gate] - 2026-08-09

PLA-1046 Option B: `.github/workflows/e2e.yml` gains a daily `schedule` (06:00 UTC) while
staying off `pull_request` / `push`. Specs under `e2e/` looked like merge coverage; they were
manual-only. Nightly makes regressions visible within a day without taxing every PR.
Dropped the stale Payload/Mongo service from the workflow (CMS is gone). Documented in
`CLAUDE.md` and `playwright.config.ts` so the suite cannot be mistaken for a gate.
Added anti-pattern `coverage-theatre-manual-only-suite`.

### Updated

- `CLAUDE.md` Commands + Git — E2E is nightly; RLS Docker claim corrected (self-hosted has Docker
  now; RLS still pre-push for minute cost)

### Added

- `context/knowledge/anti-patterns/coverage-theatre-manual-only-suite.md`

---

## [Split monster shifts actions tests] - 2026-08-09

PLA-908 (partial): broke `apps/portal/.../shifts/actions.test.ts` (~2.8k lines) into
module-aligned files matching the existing `shift-*-actions.ts` production split, plus a
shared `shift-actions.test-harness.ts`. Dropped duplicate pure-utils cases already covered
by `utils.test.ts` (kept the unique arrival/departure-null edge cases there).

### Added

- `shift-{type,crud,assignment,batch,query}-actions.test.ts`
- `shift-actions.test-harness.ts`

### Removed

- `actions.test.ts` (monster)

---

## [Packing List Composition] - 2026-08-08

Three-layer packing list (global template + camp + personal), composed at read time
with shelter-aware defaults, replacing the copy-on-seed `DEFAULT_PACKING_LIST` const.
See ADR-071 for the full decision, the rejected alternatives, and the deviations found
during implementation (Task 11's dedupe migration no longer drops
`member_packing_items` / `member_custom_packing_items` — that's PLA-1071).

### Updated

- `CLAUDE.md` Database section — new `packing_template_items` base, slug-keyed hides/
  overrides/status, removal of `seedDefaultPackingList`, citation requirement for new
  packing content

### Known gap, tracked

- The camp-copy dedupe migration (`20260808224027_packing_camp_copy_dedupe.sql`) has
  only been dry-run against an empty local database — running it against real
  prod-shaped data and reading the per-branch counts (`scripts/packing-dedupe-dry-run.ts`)
  has not happened yet. Pre-merge decision point, not resolved by this entry.
- `apps/portal/src/app/member/packing/` and the marketing dashboard organizer still
  read a single layer directly rather than composing through the new resolver —
  migrating them, plus dropping the two legacy status tables, is PLA-1071.

---

## [Currency Sweep] - 2026-08-04

Context Mesh already existed (adopted 2026-07-29, #1558). This entry records a currency pass
against main after ADRs 060–070 and the Burning Man reference-data work landed.

### Added to the mesh

- **Feature: Playa Reference Data** — member search/browse of BM camps, art, and events
- **Decision: Schema Domain Exports** (012) — indexes ADR-064
- **Decision: Package Boundaries** (013) — indexes ADR-065
- **Decision: Burning Man Search and Embeddings** (014) — indexes ADR-063/067/070
- **Decision: Browser-Reachable RLS Keys on `sub`** (015) — indexes ADR-061
- **Pattern: Schema Domain Imports**
- **Anti-Pattern: RLS Keyed on Missing Claim** (PLA-977/978)

### Updated

- Project intent — ADR count 59 → 70; playa feature listed; active-work notes refreshed
- Multi-tenancy + MCP decision outcomes linked to newer ADRs
- AGENTS.md counts and Graphite retirement note
- `CLAUDE.md` pointer + always-apply `.cursor/rules/context-mesh.mdc` so agents load/update the mesh

### Still true

- `context/decisions/` indexes `docs/decisions/`; it does not replace the ADR log
- Root `AGENTS.md` remains a symlink to `CLAUDE.md`; Context Mesh guide stays at `context/AGENTS.md`

---

## [Current State] - Context Mesh Added — 2026-07-29

Context Mesh was added to an existing, actively developed production codebase. This entry
documents the state at adoption; changes after this point are tracked above it.

### Existing Features (documented)

- **Multi-Tenancy and Org Context** — one deployment serving many camps, isolated at routing, application, and database layers
- **Authentication and Access Control** — one account across camps, per-camp profiles and roles
- **Membership Lifecycle** — application, review, acceptance, onboarding, per-year renewal
- **Dues and Payments** — dues configuration, tiers, discounts, scholarships, collection tracking
- **Shifts and Labor** — shift scheduling, signup, commitments, check-in, headcounts, meetings
- **Camp Logistics** — shelter, RVs, bikes, vehicle passes, inventory, vendors, packing lists
- **Member Groups** — households and crews joining as a unit, with bounded leader authority
- **Communications** — transactional email, campaigns, in-app notifications, delivery tracking
- **Marketplace and Directory** — camp-scoped and public listings, member directory
- **Reporting and Audit** — dashboards, reports, export, change history
- **Public API and Embeds** — REST `/api/v1`, published SDK, embeddable widgets
- **AI Agent Access** — account-scoped MCP tools over camp data

### Tech Stack (documented)

- Next.js 16 (App Router), React 19, TypeScript strict
- Supabase Postgres + Drizzle ORM; Supabase Auth, Storage, Realtime
- Hono on Next.js route handlers (`services/api`)
- Zod + drizzle-zod for validation
- Tailwind CSS + DaisyUI; three-tier UI kit
- Zustand (client state), TanStack Query (server state), TanStack Form
- Resend (transactional email), Brevo (campaigns)
- Sentry; Vitest + Testing Library; Playwright
- pnpm workspaces, Biome, Vercel

### Structure

- 5 apps (`portal`, `platform`, `auth`, `docs`, `status`), 17 packages, 3 services
- ~128 database tables
- 59 accepted ADRs in `docs/decisions/` at adoption (70 as of 2026-08-04)

### Patterns Identified

- Org-Scoped Query
- RLS Dual Client (`dbAdmin` vs `dbRls`)
- Server Action Authorization and Result Type
- Field Allowlist Authorization
- Camp Year Derivation
- Upsert Across Feature Seams
- Domain Logic in `portal-data`
- Zod Boundary Validation
- Background Queue Work
- Realtime Updates
- Component-Action Injection
- UI Kit Three-Tier

### Anti-Patterns Identified

Each is drawn from a defect that actually occurred in this repository, not a hypothetical:

- Unscoped Tenant Query
- Silent Partial Write — *found in review on PLA-971*
- Server Clock As Camp Year
- Trusting Client-Supplied Identity — *found live on PLA-964*
- Narrow Test Scope After Adding a Dependency — *occurred twice on PLA-970*
- Direct `revalidatePath` Call

### Recent Work (at adoption)

- **PLA-969** — member groups foundation: schema, RLS, leader authorization primitive
- **PLA-970** — leader ingest: domain function, server action, "My Group" member surface
- **PLA-971** — leader edits member logistics/contact fields behind a server-side allowlist
- **PLA-964** — closed a forwarded-header bypass of the OAuth confused-deputy guard
- **PLA-961** — synchronised `supabase/config.toml` with production OAuth server settings

### Adoption Notes

- `context/decisions/` **indexes** the ADRs in `docs/decisions/`; it does not replace them.
  New architectural decisions continue to go in `docs/decisions/NNN-slug.md`.
- Root `AGENTS.md` is a tracked symlink to `CLAUDE.md`. It was **not** overwritten; the Context
  Mesh agent guide lives at `context/AGENTS.md`. See that file for the rationale.

---
*Context Mesh added: 2026-07-29*
*Currency sweep: 2026-08-04*
*This changelog documents the state when Context Mesh was added and subsequent mesh updates.*
*Add new entries at the top (newest first), above the currency sweep.*

## 2026-10-06 — Admin in-house bike reads

- Add admin-role-guarded reads for camp-owned inventory, active bike types, and non-terminal rentals filtered by explicit camp year; org-scope every joined profile, type, and inventory relation.
- Publish the matching `@playaos/api-client` methods in 0.49.0 and refresh OpenAPI docs.
- Waffles can cut over these reads. Bike checkout/return, bike-type mutations, and booking-link email remain write/API gaps; full Waffles Supabase shutdown still requires closing them.

## 2026-10-06 — Documents API cutover support

- Extend `/documents` and the API client with existing JSONB content, file metadata, and signature counts; add admin detail and paginated member-signature reads with org-scoped profile joins.
- Include nullable `signatureImagePath` in admin signature reads so consumers can preserve drawn-signature download affordances; signed URLs remain server-generated.
- Reuse active member listing for profile totals. HTML content remains a string in JSONB; no schema migration.
- Waffles admin can now cut documents reads over to PlayaOS API.

## 2026-10-05 — First-party developer docs

- Added a searchable Fumadocs section at `/docs` in the root Next.js app with an interactive API reference generated from the existing OpenAPI contract, focused SDK/auth/MCP guides, and a developer changelog.
- Pointed marketing navigation and coding-agent setup links at the first-party docs. Endpoint MDX is generated at dev/build time; general camp portal help is outside this docs section.
- ADR-100 records the publication decision; the public API contract and feature scope are unchanged.

## 2026-10-05 — Application action decomposition

- Split portal admin application actions into query, invite, decision, and interview modules; retain the existing action import surface and per-module server directives.
- Membership lifecycle intent unchanged: authorization, tenant scoping, transitions, notifications, and return shapes are preserved. This is local file organization; no new architectural decision.

## 2026-10-05 — Application action coverage gate

- Application action modules now have a dedicated 100% per-file statement, branch, function, and line coverage check in CI (`pnpm test:application-actions`).
- Added scheduling prerequisite, cancellation/booking failure, authorization, notification fallback, and webhook failure tests, plus 100 generated nonpositive-duration cases with a reproducible seed.
- Removed the unreachable empty interviewer-name lookup branch: null-to-null assignment returns before reaching it. Membership lifecycle intent is unchanged; this preserves existing behavior.

## 2026-10-05 — Developer docs and prompt drift (PLA-1323)

- Generate all REST reference pages, navigation, resource links and canonical scopes; CI checks drift and validates Mintlify.
- Share developer instructions across marketing, platform, quickstart and public agent guide. Distinguish REST/embed hosts and keys, and legacy SDK identity tokens from Supabase member JWTs.
- Populate newly created API keys and matching OAuth client credentials in the same page's setup prompt without storing secrets outside component memory. Align personal agent prompts and hosted MCP onboarding.
- ADR-099 records the generation boundary and source of truth. Patch Mintlify's front-matter parser for the security-pinned js-yaml 4 API.

## 2026-10-10 — Member-safe directory contract

- [Public API](../intent/feature-public-api-and-embeds.md) and
  [Directory](../intent/feature-marketplace-and-directory.md): camp members can search/filter shared
  campmate information and open safe details; applicants cannot enumerate this directory mode.
- [ADR-106 index](../decisions/047-mobile-directory.md): explicit `directory=true` on GET `/members`
  fixes roles/projection/order and applies literal name/playa-name/city, exact-ID and scoped relation
  filters before shared list/count pagination. General admin list behavior stays unchanged.
- Directory enrichment includes confirmed attendance history only and skips private shelter reads;
  general admin enrichment remains unchanged.
- Directory mode never returns private contacts or admin enrichment, even to an admin; socials
  require explicit opt-in. Active year comes from the org. SDK gains typed `members.directory`.
- API deployment must precede companion adapter/mobile release. No schema/auth activation change.
- Local verification: 226 files / 2,269 tests passed; 27 files / 233 tests skipped by existing configuration. API/database/client checks, API production build, OpenAPI and generated-doc checks passed.

## 2026-10-10 — Member inbox contract prerequisite

- [Communications](../intent/feature-communications.md) and [Public API](../intent/feature-public-api-and-embeds.md): member-scoped sent-message inbox, counts and explicit-message acknowledgement. Admin sessions also stay pinned to self.
- [Decision 048](../decisions/048-mobile-notification-inbox.md) indexes ADR-107: server-only receipts, tenant-scoped joins, atomic validation, idempotent writes and existing portal high-water compatibility. Explicit role/all broadcasts are included; operational metadata is omitted.
- Applied the additive migration only to local Supabase, pulled the new schema into an isolated output directory and regenerated the effective RLS snapshot. Remote schema, companion/mobile adoption and native OAuth activation remain pending.
- Existing tenant-scoping and authenticated API patterns apply; portal inbox behavior is unchanged.
- Verification: 226 files / 2,287 affected tests passed (28 files / 249 existing runtime-dependent tests skipped in the unit run); the separate local runtime/RLS run passed 237 tests, including all 16 inbox SQL/isolation tests. Database/client/API type checks, package builds, API production build, lint, OpenAPI/docs drift checks, generated app docs and RLS snapshot checks passed.

- Feature intent is unchanged: this documents the existing member-token requirement and publishes the already implemented API contracts.

- Verification: source Biome has zero errors; root and API production builds and OpenAPI freshness check pass. Full fork-pool tests pass 1,102 files / 11,070 tests (30 files / 258 tests intentionally skipped). No SQL change since the explicit 237-test runtime RLS pass.

## 2026-10-11 — Complete mobile contract review corrections

- Dashboard and directory shift membership exclude canceled/waitlisted assignments; the dashboard pins its resolved year through the shift read. Restored camp referral links using verified organization routing.
- Added receipt cascade indexes and mirrored them in Drizzle; imported the new table declaration from locally regenerated Supabase types. Generated the dashboard API reference and navigation and clarified the expanded profile validation message.
- Updated dashboard/inbox decision outcomes and public API intent. Shift and inbox functional intent are otherwise unchanged: these fixes restore the already intended active-assignment and receipt behavior.

- Verification: all 1,102 test files / 11,072 tests pass (30 files / 258 tests intentionally skipped); root/API production builds, workspace package builds, portal-data types, source lint, OpenAPI/docs freshness, and Mintlify validation pass. Runtime RLS passes all 237 tests after reset; the first run hit an account-deletion fixture deadlock and passed on bounded retry. Local Drizzle introspection confirms both cascade indexes.

## 2026-10-11 — Final inbox and directory review corrections

- Communications links accept only same-site absolute paths, matching the existing portal policy.
- Directory shelter filters include confirmed assignments only. Updated feature criteria and decisions 047/048; regressions cover safe/unsafe links and the scoped membership predicate.

- Verification: 1,103 files / 11,081 tests pass (30 files / 258 tests intentionally skipped); 237 runtime RLS tests and 31 targeted regressions pass. Root/API production builds, database build/types, source Biome and diff checks pass.

## 2026-10-11 — Dashboard shelter readiness correction

- Confirmed shelter assignments only are included in the self-only dashboard; tenant, member and active-year constraints remain pinned. The existing public API intent criterion for active assignments is unchanged. Decision 049 records the projection rationale.
- Production receipt prerequisite applied using Supabase CLI after a dry run confirmed it was the sole pending migration. Verified ledger entry, RLS, browser-role read denial and both cascade indexes on the production API project.

- Verification: full fork-pool suite again passes 1,103 files / 11,081 tests (30 files / 258 tests intentionally skipped), all 12 dashboard regressions, source Biome, portal-data types and root/API production builds. Database/schema code is unchanged since the 237-test runtime RLS pass.

- Reconciled ADR-107 and its Context Mesh index with the verified production schema state; API deployment and companion/native adoption remain pending. This is documentation only; code verification is unchanged.

## 2026-10-11 — Consistent member social projections

- Reused the existing member-detail social string-map sanitizer for summary/directory output, retaining opt-in gating and rejecting malformed non-string values. Existing directory intent is unchanged; decision 047 records consistent projection behavior.

- Verification: all 1,103 files / 11,083 tests pass (30 files / 258 tests intentionally skipped), 39 targeted presenter/profile tests and 237 runtime RLS tests pass. Database build/types, source Biome and root/API production builds pass.

## 2026-10-11 — Directory shelter tenant join

- Shelter directory filtering verifies tenant ownership of the referenced shelter as well as its confirmed assignment. Added a join-predicate regression; other directory membership filters already verify the referenced shift tenant before selecting signups. Existing directory camp-boundary intent is unchanged.

- Verification: all 1,103 files / 11,083 tests pass (30 files / 258 tests intentionally skipped), profile predicate regression and 237 runtime RLS tests pass. Source Biome, database build/types and root/API production builds pass.

## 2026-10-11 — Consistent directory attendance history

- Directory summary/detail history includes only confirmed attendance through the current UTC calendar year, matching self-profile history. Future active-year planning remains separate and admin annual-year listing stays unchanged. Updated decision 047 and deterministic regressions; attendance-history intent is unchanged.

- Verification: all 1,103 files / 11,083 tests pass (30 files / 258 tests intentionally skipped), 27 targeted profile/enrichment tests and 237 runtime RLS tests pass. Source Biome, database build/types and root/API production builds pass.

## 2026-10-12 — Directory filter options

Added member-authenticated directory choices with confirmed self shelter membership in the active camp year and safe camp shift-type names. Administrative shift-type access remains unchanged; no database migration. See ADR-109 and the directory decision index.

Directory-options contract documentation includes the canonical OpenAPI export, generated reference page, navigation and resource table. Export and documentation checks pass; scope definitions are unchanged.

## 2026-10-12 — PLA-1374 privileged function grants

Live catalog audit confirmed browser EXECUTE grants on internal privileged functions. Prepared a service-only grant migration with reviewed RLS predicate exceptions and a runtime catalog/role-denial guard (ADR-110). Multi-tenancy intent now records this boundary. Verification: 240 isolated runtime tests, 11,094 root unit tests, root production build, database typecheck, zero-error root Biome and context links pass. At initial implementation, production application was pending; pgaudit remains disabled and is tracked separately by PLA-1145.

Review clarification: the migration leaves all extension-owned routines under extension management; the runtime guard audits them and exempts only pgaudit-owned event triggers. Production rollout evidence is recorded on PLA-1374.

## 2026-10-12 — PLA-1145 safe audit configuration

Prepared explicit application login-role pgAudit defaults, payload-suppression runtime coverage and persisted/effective-settings checks (ADR-111). Production was confirmed inert before implementation. Paid external export remains a separate destination/cost/access decision; rollout evidence is tracked on PLA-1145.

Verification: 242 isolated runtime tests (including actual payload checks), 11,094 root unit tests, root production build, database typecheck, zero-error root Biome and context links pass. A fresh deployed API database connection confirmed the disabled pre-change baseline.

Review correction: role-and-database defaults take precedence over existing generic overrides. The health SQL now raises on drift rather than returning successful rows with incorrect values; runtime coverage exercises conflicting overrides and rollback.

## [Scheduled-job ping verified with transaction-local fixtures] - 2026-10-12

PLA-1314: verified the Postgres → pg_net → API → ledger no-send ping with HTTP 200
and a successful empty-stats run. Review exposed indirect dispatchers that become eligible
when shared Vault entries are provisioned; the initial committed setup was rolled back,
and the ledger shows no non-ping Node runs during that window.

The isolated repeat at 2026-10-13 02:54 UTC created and deleted fixture Vault entries
inside one transaction. An independent session observed zero entries, and none persisted.
Removed the temporary API key, restored the original deployment and normal domain assignment;
API health remains 200 and the machine route is unconfigured/503 again. All 25 cron definitions
are unchanged. Existing route/key-guard tests: 31 pass. Job arming remains separately gated.

- [Decision: Node scheduled jobs via API](../decisions/031-node-scheduled-jobs-via-api.md)
- [Anti-pattern: Shared secrets implicitly arm scheduled jobs](../knowledge/anti-patterns/shared-secrets-implicitly-arm-jobs.md)
- [Operator evidence: PLA-1314](https://linear.app/feelingmindful/issue/PLA-1314)

## 2026-10-13 — Photo upload transport documentation

Clarified the multipart compatibility route’s supported total request budget and documented the existing signed original-photo upload flow in the [photo runbook](../../docs/runbooks/profile-photo-image-transforms.md#original-photo-uploads-and-request-limits). Storage object limits are separate from the deployment request-body limit; no runtime behavior changed.

Native avatar uploads now use unique member-owned keys and the shared locked photo update, preserving any old avatar object still referenced as the original. Failed updates clean up only the new unreferenced object. Adapter regressions cover repeated uploads, delegation and failure cleanup.

Broadcast continuations report progress on budget exhaustion only when this invocation committed the ready state. Merely loading an existing ready broadcast no longer resets the bounded deferral/DLQ budget. A deadline-expiry regression covers the unchanged-state case.

ADR-112 and the broadcast recovery runbook now explicitly record the existing whole-audience failure policy: contact rejection is visible, queue retries are bounded, and unresolved failures require DLQ/operator recovery rather than silent recipient exclusion. Runtime behavior is unchanged.

Recorded the accepted unused-segment risk after lost provider creation responses and a scoped cleanup procedure that preserves recorded and provider-referenced segments. The send reservation/reconciliation boundary is unchanged; no exactly-once segment-creation claim is made.

Day-copy deduplication now also reserves each accepted source slot within the batch, so duplicate legacy source rows cannot be republished. Regressions cover empty and partially populated target days with correct copied/skipped counts and portal publication.

## 2026-10-14 — Imported photo rendering

Storage-copy rewrites now preserve the public image URL contract for directory avatars and originals, while private document fields retain object keys. Compare-and-set accepts the same previously migrated key to repair old checkpoints without overwriting member edits. Regressions exercise the real adapter write and avatar transform. Membership Lifecycle intent updated; ADR-101 remains the governing cutover decision.

## 2026-10-16 — Applicant reply parity (PLA-1431)

Verified received-email events retrieve content through the Resend Receiving API, scope the
application to the portal camp and atomically store the conversation, receipt and forwarding job.
Duplicate receiving IDs do not enqueue again. Keyed forwards require Resend, bypass the key-losing
generic retry registry and stop after their conservative retry deadline for DLQ reconciliation.
Provider subscription changes and an authorized end-to-end mail rehearsal remain operational gates.
See [decision 053](../decisions/053-inbound-application-replies.md).

Review correction: interviewer replies use the validated applicant sender address directly, avoiding a return into inbound processing. Malformed or internal application-route sender addresses are rejected. Direct interviewer replies are not automatically captured in the portal conversation.

Coordinated rollout gate: inbound reply processing defaults off until the reviewed worker, receiving configuration and provider event ownership are verified; outgoing delivery tracking is unchanged.

## 2026-10-16 — Repair AI waiver editing through the actual SDK transport

- Correct the SDK tool input adapter, include current clause bodies in requests, and return applied draft results to the conversation.
- Continue successful tool turns for confirmation, bounded to five requests per user message; stop automatic continuation on failed edits and show the failure.
- Surface SDK-streamed tool input/output failures from the current user turn, including server-rejected input that never reaches the edit callback; prior-turn errors clear when the organizer sends a new request.
- Validate incoming edits before mutating the draft; report missing update/removal targets. Preserve failures across mixed-success tool batches and log rejected SDK result writes without unhandled promises.
- Start scratch drafts with no placeholder clause; prevent publishing during generation.
- Intent: [Membership Lifecycle](../intent/feature-membership-lifecycle.md). Existing stack decision and component-action pattern remain unchanged; this restores the intended integration, with no new architecture.
- TDD: observed failures before implementation for SDK input, full clause context, scratch publishing, pending generation, missing targets, malformed additions, tool confirmation, failed-edit retries, and continuation bounds. Integration tests use the installed SDK hook/parser with synthetic SSE responses, not mocked chat.
- Remaining product work: document-purpose separation, save/resume/manual editing, and purpose-appropriate signing copy. Existing publication still replaces the camp/year active waiver.

## 2026-10-17 — Apple webhook durable-session cleanup (PLA-1437)

Corrected the user-ID/JWT mismatch in Apple revocation. The webhook now uses a service-only cleanup after banning the account and attempts all independent account/API-key revocations even on earlier failures, then propagates failures for retry. PostgreSQL checks cover user isolation, refresh-token cascade, duplicate cleanup, the banned-user precondition and browser-role denial. See [Authentication](../intent/feature-authentication.md) and [ADR-114 index](../decisions/054-apple-session-revocation.md). Issued stateless token expiry and production provider acceptance remain separate gates. Deploy the migration before the Edge Function.

## 2026-10-17 — Camp SES sender identity

Configured SES senders use camp-specific addresses and optional Vault-held AWS
credentials. Ordinary mail bypasses the global queue for these configurations,
using the existing direct/retry path. Platform defaults and queued messages are
unchanged. See [Communications](../intent/feature-communications.md) and
[decision 055](../decisions/055-per-camp-ses-senders.md). Google approval and SheetDB
are deferred for Waffles, Crowded unused. Givebutter account and seven active 2026
widget mappings match source and target; presence of stored keys is not delivery
acceptance. No production sends, integration writes or scheduler changes performed.

Review regression coverage verifies identical initial/retry display names, with
explicit integration name taking precedence over camp defaults. Direct SES sends
record SES message IDs in the existing delivery-correlation column.

Name-only explicit SES integrations also bypass shared queue credentials; the
managed fallback still uses its original queue route. A resolver regression and
a queue-enabled dispatch regression cover the distinction.

## 2026-10-18 — Published-document onboarding boundary

- Member bootstrap and dashboard pending documents now require published active documents, matching the signing service and member document page. Regression test observed failing before the fix.
- A separate guarded repair backfilled the two active required agreements from their original clauses and publication timestamps, preserving existing signatures. Local canonical PDF generation passed; real member signing and final frozen reconciliation remain pending.

- Account settings now remains reachable after camp authentication without camp-preparation reads or gates. The password handoff therefore works before document/profile/shelter completion; other member routes remain gated.

- Review hardening applies published/active/camp document visibility to portal lists, signing before uploads/insertion, scoped source downloads, mobile/reminder counts and bike waiver readiness. Draft editing/setup stays administrative.
- Account settings now uses a dedicated `/account/settings` route outside the persistent member layout. The authenticated compatibility redirect preserves cookies and callback query parameters; the standalone shell retains a camp return link and account menu.

- The independent credential route reuses the settings panes and navigation. Account navigation targets the independent route; Appearance and Preferences mount the gated member hierarchy normally.

- The legacy contract transform now reads the actual source `name` (with legacy `title` fallback) and marks section-built content as generated, preventing empty titles and uploaded-file PDF fallback. Added a source-shaped regression fixture.

- Both staged agreements now have generated provenance, with source fingerprints and target whole-row/map CAS protection. Existing 198 signatures remain intact. Local PDF checks passed through the strict contract renderer (2/3 pages) and portal renderer (2/4 pages); no member signature or uploaded test copy was created.

- Portal document creation/activation and explicit waiver publication now establish the timestamp required by member visibility; API draft semantics remain unchanged. The independent account route retains the missing-profile no-access redirect.

- 2026-10-18 (PLA-1442): Align member API list/detail and bulk waiver readiness with active, published camp documents; reset signing-test once queues between cases.

## 2026-10-18 — API-owned member onboarding

Added canonical self gate plans and uncached SDK reads. Shared headless refresh, default attendance/account/documents/profile/shelter forms, and a themed container accept camp artwork, copy, classes, and header slots. Completion is inferred from existing records; successful signatures refetch progress without optimistic unlocking. The legacy Waffles backend stays isolated during rollout. Validation and release receipts are recorded in the coordinated PRs.

Review follow-up: gate status no longer depends on parsing a later document. Malformed content remains blocking when signing is selected, while attendance/account screens remain available. Required/waiver classification continues to use the existing shared document-type policy.

Portability/legal review: external-only agreements retain their URLs; preview and PDF resolve canonical camp/year variables without modifying editable templates. Shelter-name generation is injected and optional, asynchronous pickers ignore superseded requests, and signed-copy downloads remain available outside the selected gate. New regressions cover these boundaries.

Recovery follow-up: the shared ready-content outlet preserves sharing/confirmation screens across server layout refreshes. Saved shelter creation/request decisions retry only status reads. Pending-payer read errors are visible and retryable. The existing-payer backend lookup remains non-completing until the join succeeds; its existing transaction regression was verified. Invalid structured content cannot render an empty strict signed-PDF source.

## 2026-10-22 — Burning Man discovery simplified (playa-sa6)

MCP official camp/art/event tools use on-demand direct reads with a bounded cache and explicit freshness/failure semantics. Semantic similarity tools, mirror query/embedding code and BM-only edge consumers are removed. Portal retains curated guides while imported event/art browsing is retired. Old reference REST/member URLs and sync status return explicit 410 responses. A forward migration retires the five exact BM schedules and enqueue functions, retaining source rows, schema, queues and history. Deployment and production quiet verification remain separate release steps. See [ADR-118](../../docs/decisions/118-burning-man-mcp-on-demand-cache.md), [feature](../intent/feature-playa-reference-data.md), and [cache pattern](../knowledge/patterns/on-demand-external-data.md).

PR #2168 review verification: dated midnight-wrapping MCP windows preserve the prior evening-plus-following-morning semantics, including an exclusive upper bound; a regression test was verified failing before the fix.

The marketing event/art catalogs, links and sitemap entries are also removed. MCP event reads tolerate failed optional camp/art name enrichment, with explicit incompleteness warnings; primary event failures remain tool errors.

Validation also surfaced a blocking Next.js security advisory for 16.4.0. All six Next.js app dependencies are patched to 16.4.2 before release.

Deep Research search preserves independent directory/marketplace hits when Burning Man sources fail, with explicit per-source unavailable status. Regression verified failing before the fix.

Cache admission saturation uses the same 24-hour age-checked stale fallback and retry backoff as failed refreshes. Regressions cover six pending downloads, eligible stale data, expired data and cold requests.

## 2026-10-23 — Shared camp portal source audit (playa-3nz.1)

Recorded reachable member/admin workflows, public component and API contracts,
consumer owners and verification gaps in the [parity audit](../../docs/plans/shared-camp-portal-parity.md).
Production Wafflecamp dues/application-detail redirects exclude dormant local
screens; existing onboarding/signing remains canonical. [ADR-122](../../docs/decisions/122-shared-camp-portal-components.md)
and its [index](../decisions/058-shared-camp-portal-components.md) record extraction
boundaries. Feature intent is unchanged: this audit specifies implementation
boundaries and does not change user-facing behavior. Product implementation,
provider activation and staged rollout acceptance remain pending.

## 2026-10-23 — Shared member document hub (playa-3nz.2)

Wafflecamp's member documents route now consumes the public shared hub with
current/historical resources, signing and signed-copy receipts. Its host adapter
retains authenticated transport, error reporting, gate/layout refresh and the
existing Office/PDF renderer. Shared onboarding signing is reused; a saved
signature cannot optimistically complete API requirements. Read retries preserve
receipts and avoid repeating writes. See [ADR-122](../../docs/decisions/122-shared-camp-portal-components.md)
and the [three-tier pattern](../knowledge/patterns/ui-kit-three-tier.md).
Validation evidence is recorded in Beads; staged visual/authenticated rollout
remains a separate acceptance task.

## 2026-10-23 — PR #2171 review hardening

BRC bounds self-identity requests and distinguishes temporary unavailability from
invalid credentials. Protected requests fail closed with retryable 503 responses;
rotated/exchanged encrypted sessions survive a subsequent identity outage, and the
callback offers a portal retry without replaying its consumed code. The existing
server error boundary refetches the current route through Next.js retry rather
than navigating away. Shared signing
returns focus to stable document cards when successful writes replace their
triggers. Preview referrers now retain the origin required by YouTube embeds.
See [ADR-121](../../docs/decisions/121-brc-current-oauth-and-member-identity.md),
[ADR-122](../../docs/decisions/122-shared-camp-portal-components.md),
[authentication intent](../intent/feature-authentication.md) and
[onboarding intent](../intent/feature-member-onboarding.md).

Follow-up PR review covers issuer/client expiry skew: refreshable BRC sessions
renew proactively and an initial identity 401 gets one bounded renewal attempt.
Role refusals and rejected replacements remain denied; valid unrefreshable tokens
retain their remaining lifetime. Regression coverage includes forwarded rotated
cookies, denied-admin navigation and transient failures after the retry.

## 2026-10-23 — Shared member dashboard (playa-3nz.3)

Wafflecamp adopts shared dashboard composition for member profile, shifts, next
dates, meetings, preparation items and supplemental readiness. Public display
contracts and host-supplied statuses keep camp copy, links and optional modules
configurable. Camp artwork, avatars and photo/diet/referral content remain host
slots. Existing host readiness calculations stay separate from the authoritative
onboarding plan; no gate rule engine moves into the UI packages. Unavailable
reads remain failures instead of completed/empty dashboards. See
[ADR-122](../../docs/decisions/122-shared-camp-portal-components.md) and the
[three-tier pattern](../knowledge/patterns/ui-kit-three-tier.md). Automated
validation is recorded in Beads; authenticated appearance and rollout acceptance
remain `playa-3nz.8` and `playa-j7g.6`.

The dashboard browser check exposed an absent app-local neutral UI package in
Wafflecamp’s Tailwind source scan. Its dependency is now explicit so production
CSS retains progress colors after the legacy widget source is removed.

## 2026-10-23 — Shared profile, photo and communication forms (playa-3nz.4)

The member profile and preference routes adopt shared public controls with
canonical save/read coordination, explicit clears, configured fields and
permission-sensitive notification controls. Interactive exports retain a dedicated
client boundary. Wafflecamp keeps its cropper and authenticated transport;
onboarding and admin photo consumers use thin adapters to the same shared photo
interaction. The existing full admin form remains live until its own extraction.
Member annual reads and writes now use the backend’s active camp year. Dormant
phone verification remains disabled. See [ADR-122](../../docs/decisions/122-shared-camp-portal-components.md)
and the [three-tier pattern](../knowledge/patterns/ui-kit-three-tier.md).
Validation evidence is tracked in Beads; staged authenticated acceptance remains
separate from source adoption.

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

## 2026-10-24 — Shared dues presentation and payment launch boundaries

Extracted live member payment summary/history and portal tier selection; payment
launches remain distinct from canonical confirmation. BRC financial reads fail
unavailable instead of inventing zero balances. Provider activation and staged
authenticated acceptance remain outside extraction. See [dues intent](../intent/feature-dues-and-payments.md)
and [ADR-122](../../docs/decisions/122-shared-camp-portal-components.md).

Wafflecamp preview validation repeatedly reached compilation and then exhausted
Vercel memory during TypeScript. Its build command now appends a 2 GiB Node heap
cap, matching successful local builds while preserving caller flags and normal
typechecking. Provider settings and paid build resources remain unchanged.

## 2026-10-24 — Bounded shared admin workflows (playa-3nz.7)

- Published client-only admin roster/queue/actions and repaired existing action,
  transition and annotation primitives; retained host tables, filters and queries.
- Added API-owned advisory application capabilities and canonical read
  reconciliation locks, including read-only retry after acknowledged writes.
- Adopted shared W roster/queue and application activity presentation; retained
  scheduling/providers and unrelated admin workflows in their hosts. BRC admin
  adoption and cross-consumer acceptance remain pending. See
  [ADR-122](../../docs/decisions/122-shared-camp-portal-components.md) and
  [source inventory](../../docs/plans/shared-camp-portal-parity.md).

- Admin extraction precision: live W member edit history also uses the shared
  feed; configured-year detail reads distinguish real 404 from unavailability.
  The consumer pattern records canonical-reconciliation mutex semantics.
  Independent scheduler defect `playa-chhay` remains outside this extraction.

Review hardening for the same admin slice preserves row action state across real
table rerenders, keeps failed-rejection Cancel accessible, restores closed-dialog
focus through a stable fallback, and lets optimistic pending state end with its
React action scope. Regression coverage includes independently pending rows and
pointer recovery without Escape.

## 2026-10-24 — BRC member API adoption (playa-j7g.3)

BRC member home, dues/history, profile/photo/preferences, documents/waivers and
directory adopt public shared presentation with verified request-bound APIs.
Configured-year and actor checks replace unbound private reads; failures remain
unavailable. Existing year-joined editing, member URLs, branding and shift queues
are preserved. Legacy application-ID waiver signing is removed; signatures and
receipts retain canonical identities. `/member/onboarding` makes all five
API-selected gates actionable through the shared onboarding journey. Bound
own-year actions and atomic shelter completion preserve API authority; canonical
rereads govern advancement and failed reads remain retryable.
Admin adoption and staged deployment/rollback acceptance remain pending. See
[ADR-121](../../docs/decisions/121-brc-current-oauth-and-member-identity.md),
[ADR-122](../../docs/decisions/122-shared-camp-portal-components.md), and
[BRC member intent](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md).

## 2026-10-24 — BRC administrator API adoption (playa-j7g.4)

BRC administration adopts verified actor-bound reads/writes, configured-year
roster, application triage, dues, shifts, activity, settings and scheduling. Shared
queue/roster/actions/annotations reuse one application controller across panels.
Unavailable reads remain failures; partial or unknown email delivery shows a
receipt without a blind retry. Active booking links and canonical branding gain
additive public read fields. Public submission and token booking remain intact;
no real messages, charges, calendars or provider configuration are changed by
validation. See [BRC administration intent](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)
and [ADR-121](../../docs/decisions/121-brc-current-oauth-and-member-identity.md).
Staged acceptance and legacy reconciliation remain separately gated.

Browser hardening retains local application/dues receipts and read retries during
sustained canonical outages, avoiding automatic server-page refresh that unmounts
the controller. Manual entries use the canonical year ledger and eligible payer
read model, rather than fabricating a dues row after a pending-payment insert.
See [canonical retry](../knowledge/anti-patterns/canonical-retry-via-server-page-refresh.md)
and [manual payment compatibility](../knowledge/anti-patterns/manual-payment-via-pending-record.md).

## 2026-10-25 — BRC application receipts and read-only reconciliation (playa-j7g.5)

- Added opt-in immutable public application receipts with private server-only persistence, configured-year fresh writes and transactional race recovery; existing browser grants and strict wizard questions remain intact.
- BRC preserves typed original answers, omits fabricated identity/consent values, saves before optional mail/mirroring and never replays side effects on receipt recovery. Failure telemetry contains bounded metadata only.
- Added a guarded duplicate-preserving historical comparison report. Unknown years and ambiguous matches remain visible; SheetDB is retained and no historical import or notification replay is activated.
- [ADR-123](../../docs/decisions/123-brc-application-receipts-and-reconciliation.md), [decision index](../decisions/059-public-application-receipts.md), [public application intent](../../apps/brc-pickleball-club/context/intent/feature-public-applications.md) and [fabricated-answer anti-pattern](../knowledge/anti-patterns/fabricated-application-answers.md) record the boundary. Authenticated staged delivery/release acceptance remains separate.

## 2026-10-27 — Sentry audit and Waffles reliability (playa-1zhnc)

- Removed inherited Wafflecamp Vercel schedules; disabled scheduling on the obsolete staging and live PlayaOS-backed Waffles projects. Existing backend/auth guards and canonical job arming remain unchanged. See [scheduled job ownership](../decisions/031-node-scheduled-jobs-via-api.md) and [camp website intent](../intent/feature-camp-websites.md).
- Background polling pauses offline, resumes on reconnect, and ignores expected cancellation or late unmounted failures. Actual refresh failures stay reportable.
- The browser error filter identifies the WAFFLES-ADMIN-A0 injected Vercel-toolbar storage exception while preserving application and mixed-stack errors. See [Wafflecamp auth/access intent](../../apps/wafflecamp/context/intent/feature-auth-access.md).
- Dues, shifts and authentication product contracts are unchanged: the portal timeout lacks a failing query in its event, and the mobile callback identifies an upstream OAuth server error rather than a token-parsing defect. No speculative query, provider or session changes were made.
- Waffles recognizes the API’s explicit disabled DustJunkie integration response and shows a disabled-rentals state without logging three expected errors. Other 403 responses and vendor outages remain failures (WAFFLES-ADMIN-A5).

## 2026-10-27 — Contain driver startup timeouts (playa-4bp9x)

- Backported postgres.js PR 1265 into the package's ESM, CommonJS and worker distributions through the existing pnpm patch mechanism. Failed array-type discovery rejects waiting callers, closes the unusable connection and reloads parsers on reconnect instead of leaking a process-level rejection.
- Added isolated wire-protocol regression tests for both Node module formats: query/reservation errors, queued work, reconnect, array decoding and successful startup. The six failure cases reproduce against the published driver. No real databases, migrations or RLS fixtures are involved.
- The portal event has the same unhandled `57014` signature, but lacks a query proving its exact origin. Deployment observation remains necessary; no timeout settings or Sentry error filters were changed.
- [Multi-tenancy intent](../intent/feature-multi-tenancy.md) is unchanged: this restores availability within existing camp access boundaries. Existing dual-client/RLS decisions stand; this is a dependency bug fix, not a new architectural choice. [The anti-pattern](../knowledge/anti-patterns/unhandled-driver-type-discovery.md) records evidence, the upstream fix and patch retirement criteria.

## 2026-10-27 — Wafflecamp mobile workspace import

- Imported current remote main 9f1da34 with filtered path history and file provenance. The initial stale local snapshot was discarded before publication; the original checkout/untracked files stay untouched.
- Preserved current member API migration, guarded offline writes, maintenance handoff, Burn retirement, native OAuth scaffolding, assets and Expo/store identity. Backend/auth activation and releases remain separate.
- Added app-local pnpm/CI validation, calendar patch ownership, manual release/Detox workflows and root EAS exclusions. Native React stays at 19.2.3 while existing web consumers retain 19.3.0.
- [ADR-130](../../docs/decisions/127-wafflecamp-mobile-workspace.md) records compatibility and rollback; [companion intent](../intent/feature-camp-websites.md) records preservation boundaries. Validation is against the current source snapshot, not the discarded local import.
- Verified current source: 1,448 tests in 140 files with coverage thresholds intact; lint, typecheck, online Expo compatibility, frozen workspace install, iOS/Android prebuild and all-platform exports pass. Workspace namespace/typecheck guards (7 tests) and CI/boundary guards (16 tests) pass. All 699 provenance entries are accounted for; runtime/config identity files match source. Signed native builds and device acceptance have not run.
- Pre-push validation added native pagination/rename coverage to the real workflow-selector harness. Corrected pnpm/Vitest argument forwarding in CI and guidance so the two-worker resource limit reaches Vitest; a regression guard rejects the extra argument terminator.
- PR review hardening awaits push-token cleanup before provider sign-out, corrects the native smoke flows and explicitly prepares Detox/simulator prerequisites. Source hashes remain historical provenance; intentional review adaptations are labeled.

## 2026-10-28 — PLA-1069: evidence-based auth/widget diagnostics

Successful OAuth verifier checks now use breadcrumbs; absent-verifier warnings still flush before redirect. Genuine authentication failures remain reportable. Wafflecamp regression fixtures preserve ambiguous raw widget/app stacks; the first-party guard remains unchanged because source mapping identifies the SDK wrapper only after ingestion. Both vendor-only widget groups (six events checked) are archived with automatic spike reopening. Portal database errors remain reportable. Product authentication/payment flows are unchanged; their intents record diagnostic visibility guarantees.

## 2026-10-30 — Event finance review hardening (PLA-2198 / PR #2202)

- Annual fee, discount, vendor quote and Givebutter widget upserts now target the event-null partial indexes with organization identity. Annual widget readers explicitly exclude event-owned rows.
- Event-native dues lines, budgets and Givebutter widgets no longer inherit the server calendar year; legacy writers already provide their annual year. Event scholarship codes remain locally event-eligible and are excluded from default Givebutter campaign synchronization/reconciliation.
- Budget and scholarship API/OpenAPI contracts expose nullable years and event identity; scholarship SDK types and the payments-to-collection Drizzle composite FK now match the database.
- Event financial rehearsal now blocks every source obligation involved in a duplicate same-event/profile scholarship or discount claim, even when eligibility already exists. Synthetic correction-and-rerun coverage confirms both rows can be repaired without mapped-source drift; user-facing dues behavior is unchanged.

## 2026-10-30 — Canonical event backfill rehearsal (playa-0i3qp.10.1)

- Added a source-to-target mapping ledger with deterministic camp-year event IDs, preserved work-weekend and participation IDs, typed camp/work-weekend historical details, and explicit unresolved blockers.
- The runner is transaction-scoped, rollback-only by default, rejects source drift, links rollover events after event creation, and keeps same-year work weekends distinct from camp events.
- A synthetic isolated Supabase rehearsal verifies rollover provenance, source details and payment evidence, dry-run rollback, idempotent reruns and source-drift conflicts. Unresolved source rows can be corrected and re-evaluated while mapped-row drift stays protected. Deleted-account RSVP details are scrubbed while payment evidence remains, tombstoned participation is explicitly excluded, and self-rollovers become blockers. Production preflight, blocker resolution, consumer cutover and demo remain.
- Review follow-up scopes application decisions to annual/matching-event records, preserves vehicle-pass facts, compares dates chronologically, avoids invalid generated slugs, and ensures profile deletion scrubs canonical participation logistics and typed personal details. The populated fixture is explicitly opted into only for isolated local databases.

## 2026-10-30 — Event requirement lifecycle and deletion review follow-up

- Participant requirement reads now require a published or archived event; draft snapshots remain admin-only through a narrow RLS-safe lifecycle predicate.
- Profile deletion clears only the completion actor while retaining completion evidence, including deletion paths outside the account-cleanup helper. The completion contract accepts a null actor.
- Regression coverage verifies draft participant visibility, actor deletion, admin RLS execution and stable UUID ordering. Drizzle event relations now name the completion-event join explicitly.

## 2026-10-30 — Annual event operations provenance backfill (playa-0i3qp.10.2.1)

- Added a rollback-only-by-default operational backfill for annual applications, submission receipts, required documents, signatures, admin teams and event dates. Exact camp-year ledger targets remain usable when event lifecycle blockers are still open; existing regional event IDs take precedence.
- Receipt replay keys and payload hashes, document/signature IDs and signed evidence remain unchanged. Reusable resources and dues dates remain organization-scoped; unclassified date categories remain explicit blockers.
- An isolated Supabase integration fixture verifies same-year Burning Man/regional separation, receipt/signature parent identity, preserved signed PDF/provider evidence, reusable/global scope, dry-run rollback and idempotent retries. Implementation is in progress; financial/logistics backfills, production preflight and demo work remain.
- Review hardening blocks duplicate event-application targets and mapped-row target drift, preserves mismatched-year receipts, keeps shared/reusable documents organization-scoped, infers a required document's event only when every linked application has complete same-event provenance, leaves in-flight account deletions unresolved, and gives completed deletion tombstones a nonblocking excluded disposition without rewriting signed evidence.

## 2026-10-30 — Logistics backfill review hardening (playa-0i3qp.10.2.3)

- Validated child task years before inheriting parent event scope, allowed explicit event assignments to resolve default-year meetings, and made year-only ambiguity an explicit blocker.
- Preserved first-timer checklist applicability and original source snapshots/timestamps across retries; unresolved event and requirement mappings cannot create completion evidence.
- Invalid legacy checklist names and bike rental exclusion conflicts now become repairable mapping blockers. Cross-year task conflicts, timestamp fidelity, requirement reconciliation, checklist applicability and rental-window retries pass in the isolated logistics rehearsal.
- Portal production build, DB/portal-data typechecks, logistics script compilation, contract tests and the isolated runtime RLS suite pass. No production data was used; the PR review loop remains open.

## 2026-10-31 — Logistics retry provenance review fixes (playa-0i3qp.10.2.3)

- Child tasks with a year that lacks a mapped event remain unresolved on retries even after parent event propagation; checklist completion targets must match the preserved source timestamp.
- The migration ledger stores only checklist progress/custom-item timestamps and clears other raw source snapshots. The backfill checks legacy shift-type, meeting-creator and signup-actor organization references before event mapping.
- The isolated logistics rehearsal covers unmapped-year retries, completion timestamp conflicts, missing timestamps with existing targets, and timestamp-only provenance for both checklist tables. No production data was used.
- The runner preloads camp-year event mappings, keyset-pages source tables in 100-row batches, batches event/participation/reference validation, and uses `SHARE UPDATE EXCLUSIVE` table locks compatible with ordinary row writes. Legacy writers still require operator quiescence for final reconciliation. The runner has no fixed statement timeout; migration DDL uses transaction-local lock and statement timeouts.
- Parent task mapping preflights assignees and comment authors throughout its descendant tree against the target event's participation before the scope-sync trigger can cascade; missing actors block the root mapping and remain repairable.
- Completion retries distinguish an absent timestamp snapshot from a snapshot that intentionally preserves null source timestamps. Removed a migration update that could not affect rows because its new snapshot column starts null.
- Replaced database cursors with keyset pages for logistics source rows and checklist completions, validating non-participation profile references within each organization and preserving timestamp precision in conflict checks.
- Profile-reference validation tracks each populated column independently; a synthetic payer request with one same-org and one cross-org profile proves a valid reference cannot mask an invalid one.
- Extended organization checks to shelter RV payers, shelter inviters and kitchen-note authors, and tenant checks to reusable bike waiver documents. Root rows ignore unresolved camp-year candidates, and unchecked checklist rows remain blocked when matching completion evidence still exists.

## 2026-10-30 — Event finance backfill rehearsal (playa-0i3qp.10.2.2)

- Added a transaction-scoped, dry-run-by-default backfill for annual financial obligations with ledger-backed year mapping, direct event provenance and parent fee-tier resolution for same-year events.
- Kept provider payment/refund roots org-wide; event-attributable dues lines gain event links, while donations without explicit allocation remain unallocated. Unresolved obligations block cutover.
- Isolated synthetic integration coverage checks rollback, per-event totals, stable provider identities and idempotent reruns. No production data was changed; consumer cutover remains separate.

## 2026-10-31 — Financial backfill review follow-up (playa-0i3qp.10.2.2)

- Fee assignments that collide after event mapping are both kept unresolved so a correction can be retried without having persisted a winner.
- Source collision checks now index each candidate's event once by organization, participant, obligation type and event instead of rescanning and re-resolving the full row set per obligation.
- The isolated finance rehearsal verifies both colliding fee assignments stay unresolved and then map to distinct events after correction. No production data was used.

## 2026-10-31 — Canonical event migration preflight and recovery (playa-0i3qp.10.3)

- Added a rollback-only preflight that runs canonical events, applications/documents, finance and logistics in one outer transaction and reports unresolved source IDs/reasons without persisting writes.
- Made each backfill runner transaction-aware so it can participate in the outer rehearsal transaction while preserving standalone apply and dry-run behavior.
- Added an isolated recovery fixture for a missing camp-year association, safe rollback, a partially applied canonical stage, corrected provenance and idempotent forward recovery. The five backfill/rehearsal integration files pass together (6 tests).
- Added the production prerequisite/recovery runbook. No production connection or data was used; production schema drift, data blockers and backup restorability remain unverified.

## 2026-10-31 — Canonical event query foundation (playa-0i3qp.11.1)

- Added organization-scoped canonical event listing/lookup and event-specific participation reads.
- Added a temporary year adapter that resolves only explicit main-event provenance. Missing and ambiguous mappings are reported without selecting by date, status or server year.
- Verified same-year events remain distinct and event lookup stays inside the requested organization on an isolated local Supabase project. Annual reports and operational consumer cutover remain in progress; no production data was used.

## 2026-11-01 — Event finance projection review follow-up (playa-0i3qp.11.1)

- Kept annual `dues_summary` unchanged and added a separate `event_dues_summary` projection so year-based reports retain attributed receipts.
- Marked the Drizzle view as `securityInvoker` and revoked `anon`/`authenticated` access; integration coverage verifies browser roles, including inherited `rls_client`, cannot select finance aggregates.
- Added query tests for event-only, event-over-year, and annual-only filter selection. No production migration was applied.

## 2026-11-01 — Event-keyed member dues status projection (playa-0i3qp.11.1)

- Added a server-only `event_member_dues_status` view and org/event-scoped query helper. Member payment totals, attendance intent, and RV shelter details follow the selected event; retained payment-year metadata does not select or merge event receipts.
- Kept the annual `member_dues_status` view and helper unchanged. Same-year main/regional fixtures verify separate event totals, yearless event receipts, preserved annual totals, and denied browser-role access.
- The migration replayed on an isolated local Supabase stack and runtime RLS suites passed (328 passed, 1 skipped; portal-data 8 passed). No production schema or data was changed.

## 2026-11-01 — Event shift coverage report (playa-0i3qp.11.1)

- Added an event-keyed shift capacity projection with empty-event rows, waitlist counts and published-shift totals.
- Canceled and waitlisted signups do not fill shift slots; member sessions cannot read organizer coverage totals through the security-invoker view.
- Updated the canonical view inventory and migration notes. Legacy annual shift reports remain until their consumers select an event.

## 2026-11-01 — Event-keyed budget reports (playa-0i3qp.11.1)

- Added event/category budget totals and overall event budget projections, keeping same-year festivals independent and including zero-budget events.
- Preserved the legacy annual budget views for rows without event attribution; event reports are server-only and require an authorized org-admin caller with explicit org/event context.
- Added isolated database coverage for annual compatibility, cross-organization isolation, empty events and denied browser-role access. No production migration was applied.
## 2026-11-01 — Event vendor liability report (playa-0i3qp.11.1)

- Added a server-only vendor payment summary keyed by organization, event and vendor, including paid, pending, overdue and outstanding amounts. Shared vendors remain separate across events; payments without event attribution remain in the annual compatibility view.
- Added isolated same-year, cross-organization, annual-compatibility and browser-grant coverage. No production migration was applied.

## 2026-11-01 — Supplemental event logistics reports (playa-0i3qp.11.1)

- Added event-scoped RV power, shelter distribution, kitchen dietary alert, and shirt-size projections. Sensitive dietary summaries are restricted to confirmed attendees with arrival dates and privileged server-side access.
- Preserved annual projections for legacy consumers and added org/event-scoped query helpers plus same-year and cross-organization integration coverage. No production migration was applied.
- Preserved EpiPen-only participants in the event health alert projection and added negative coverage for pending, not-attending, and unknown-arrival participants.

## 2026-11-01 — Event liability anonymous signature matching (playa-0i3qp.11.1)

- Counted anonymous waiver signatures linked to an application only when its organization, event and participant match the selected arrival alert.
- Added an isolated integration fixture for an application-linked signature; production schema and data were not changed.
## 2026-11-01 — Event shift schedule report (playa-0i3qp.11.1)

- Added a service-role-only `event_shift_details` projection and an org/event-filtered database query for organizer shift schedules.
- Legacy annual shift details, eligibility and no-shift gap views now exclude event-owned shifts; shift type and signup joins include organization scope.
- Updated the view inventory and Context Mesh. Runtime route selection and event-specific eligibility/gap consumers remain open under the event consumer cutover.
## Event shift eligibility and gap reports (2026-11-01)

Added event-keyed eligibility pool, per-user eligibility, and no-assignment gap projections. They use confirmed attending event participation and that participation's arrival/departure dates, keep same-year events separate, preserve the camp build-crew setup indicator where camp details exist, and ignore canceled or waitlisted signups when finding active assignment gaps. Later profile role or account-status changes do not hide a confirmed attendee, and attendance duration includes both endpoint days. Gap, shift detail, and capacity projections consistently resolve legacy null-event signups through their org- and event-scoped parent shift; eligibility readers target one shift or participant to bound their result size. The privileged typed readers require explicit organization and event filters; the eligibility/gap projections are service-role-only. Annual compatibility views remain scoped to null-event shifts. Isolated same-year/cross-org runtime RLS and integration coverage passes; no production migration was applied.

## 2026-11-01 — Portal event navigation context (`playa-0i3qp.11.2.1`)

- Added explicit URL event selection with URL-over-preference precedence and a host-only HttpOnly cookie for remembered navigation; middleware strips spoofed internal event headers and forwards the selection only as untrusted context.
- Admin/member layouts validate same-organization ownership and event lifecycle on each request. Invalid explicit selections are not found; inaccessible remembered preferences are ignored. No selector is exposed until route reads consume event data.
- Kept navigation preference out of the relational domain schema; canonical event and operational identity remains relational. See [ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md#navigation-context-implementation-outcome) and [event operations](../decisions/065-canonical-event-operations.md).

## 2026-11-01 — Event dues payment detail query (`playa-0i3qp.11.1.4`)

- Added `listEventDuesPayments(orgId, eventId)` for event-owned dues lines with separate recipient and payor names plus payment state/date/method metadata. Every read filters the canonical line by organization and event, and tenant-scopes each profile and payment join.
- Returns each event line's amount without the shared payment root amount because one transaction can span Burning Man and a regional. Keeps the annual year-based helper unchanged.
- Added same-year, yearless-line, distinct-payer/recipient and cross-organization isolated integration coverage plus query filter assertions. No schema migration or production data was applied.
# 2026-11-01 — Member event context

- Added a published-event chooser backed by the authenticated profile's participation records.
- Member event selections are revalidated as participation access on each request; stale preferences are ignored and inaccessible explicit URLs fail closed.

## 2026-11-02 — Member shifts use canonical event context (`playa-0i3qp.11.2.4`)

- Member shift browsing, commitments, coworkers, counts, self-signup and cancellation are limited to the selected published event and the authenticated profile's event participation.
- Shift eligibility uses event participation dates when present; event-local timezone controls signup windows. General events do not require camp travel dates, and an unselected route has no active-year fallback.
- Shared signup helpers retain legacy callers while event callers pass an explicit event ID. Capacity locking, duplicate checks and waitlist promotion remain in place.

## 2026-11-02 — Member event selection excludes declined and cancelled participation (`playa-0i3qp.11.8`)

- The member event selector and URL/preference event selection share `MEMBER_VISIBLE_PARTICIPATION_STATUSES` (`@playa-os/db/schema/event-participation`): pending, confirmed, waitlisted and legacy_unknown.
- A declined or cancelled participation now behaves like no participation: the event is not listed, and selecting it by URL or a stale preference resolves to no event.

## 2026-11-03 — Flag unattributed Givebutter payments for admins

`resolveGivebutterCampaignAttribution` stays the only campaign classifier. When it returns unresolved (a campaign with no mappings, mapped to several events, or mixing event and annual tiers), `processGivebutterPayment` now also writes a `transaction_reconciliation_skipped` marker keyed `event-attribution:<paymentId>` (a redelivery only bumps `last_seen_at`) and raises a warning plus a Sentry event. This is the same treatment the ticket path already gives `ticket-activation:<paymentId>`. The payment's dues lines still keep no event, tier or year.

## 2026-11-02 — Event-scoped member readiness (`playa-0i3qp.11.2.5`)

- Member onboarding now resolves attendance, required versioned checklists, signed documents, camp logistics, and shelter assignments from the selected event participation.
- Profile identity remains organization-scoped. Transport and shelter readiness, shelters, assignments, and RV add-on fees are written against the selected event; event join links preserve that event context.
- First-timer requirements are limited to members with no previously attended event. Events without camp logistics do not require transport or shelter setup.
- This slice uses the canonical event participation, camp detail, event requirement, fee and shelter schema; no migration was required.
