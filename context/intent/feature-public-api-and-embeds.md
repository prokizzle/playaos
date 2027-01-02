# Feature: Public API and Embeds

## What

Programmatic access to a camp's data for outside systems, and embeddable widgets a camp can drop
into its own website — dues, forms, calendars, and listings — that stay in sync with the portal.

Access is granted through camp-scoped credentials that a camp issues and revokes itself.

## Why

Many camps already have a website and an identity they do not want to abandon. Forcing them to
choose between their own site and a working member system means they keep the spreadsheets.

Embeds and an API let PlayaOS operate behind whatever a camp already has, and let technical camps
automate the parts specific to them.

## Acceptance Criteria

- Camp directory and contact integrations match names consistently despite missing accents or small spelling mistakes, retain short literal matches, and preserve their existing private-contact boundaries.

- Members can retrieve their own original photo for recropping without administrator access. Missing originals remain visible failures, and recropping the avatar preserves the original photograph.

- External applications can recover an exact accepted submission using a camp-scoped receipt; changed answers conflict, and fresh submissions use the configured camp year.
- An anonymous application submit never matches its email to an existing profile: it always creates its own applicant, so it can neither overwrite someone's draft nor reveal that an email exists. Only the same client-generated `submission_id` replays an accepted submit, and the drop-in forms reuse it only while the answers are unchanged (the same id with edited answers is 409 `submission_conflict`). A verified IdP Bearer resubmits as that profile and ignores the body email (playa-0i3qp.11.76).

- Administrators can select actual active interview booking links and read back saved camp branding through camp-scoped contracts; missing configuration remains distinguishable from a read failure.

- Camp consumers can share schedule and signup controls without changing member identity or silently switching between self-service and administrator operations. Published schedules, occupied capacity and waitlist placement remain service-owned.

- Camp consumers can reuse member profile, avatar and communication controls
  without receiving server credentials or assuming another member’s identity.
  Annual edits follow the camp year; original photos remain distinct from avatars.

- Camp consumers can reuse dashboard presentation with their own wording, links
  and optional sections while retaining the service-owned preparation decisions.

- Camp consumers can render member document workflows through public data and
  authenticated action contracts, with no guessed application identity or
  privileged data imports.
- Branded club portals resolve the signed-in person within their own camp before granting member or administrator access; a login account identifier is never treated as a camp membership identifier.

- [x] Members cannot sign or download camp drafts, and unpublished agreements do not appear in preparation requirements or reminders.


- [x] Onboarding and dashboard document reminders offer only published active agreements that members can sign.


- [x] Integrations can replace an original member photo independently of the directory avatar; empty photo updates are rejected.

- [x] Members can choose their own shelter or camp shift category when browsing campmates without administrative access.

- [x] Members can retrieve their personal camp briefing with active assignments and a camp invitation link.

- [x] Integrations can fetch a member’s own inbox and unread count, then acknowledge explicit messages without exposing other recipients.

- [x] Camp members can search real/playa names, filter attendance or location, and open shared
  campmate details without accessing private contact or administrative information.

- [ ] Camps can issue and revoke their own API credentials
- [ ] Credentials grant access only to the issuing camp's data
- [ ] Camps can embed portal functionality in their own website
- [ ] Embedded widgets reflect current portal data
- [ ] The interface is documented and versioned for outside developers
- [x] Anonymous embed application submit refuses established profiles (role must be applicant with a submittable status) (PLA-1075)
- [x] Embed waiver signing needs proof of the application, not just the camp key: a member's Bearer signs only their own application (else 403), and an anonymous sign must carry the 24h `signingToken` the application submit returned for that application (else 401). The token is an HMAC keyed by `EMBED_SIGNING_SECRET`; with the key unset the submit omits it and anonymous signing is refused (playa-0i3qp.11.74)
- [x] Reading an embed waiver signature's status or PDF needs the same proof as signing it, since the PDF carries the signer's name, IP and signature image. A Bearer member reads only their own signatures or applications (else 403). An anonymous caller sends the application's `signingToken` in the `X-Signing-Token` header, never the URL (else 401, before any lookup). The same `waiver_sign` token is accepted for both, and it reads only anonymous signatures, never one a member made with their Bearer. A bare `applicationId` no longer reads anything, and a missing id and someone else's get the same 403 (playa-0i3qp.11.75)
- [x] `@playaos/sdk` dues widgets show one named scope. `<DuesStatusBadge>` and `<CrowdedPaymentWidget>` take `eventId` (with an optional `year` label, which an undated event needs) or `year` alone (annual dues, no event) and read only that row, so two events in the same year never stand in for each other and a paid sibling event never reports success. Changing the Crowded widget's scope ends its polling session. The unused Stripe-era `DuesPaymentWidget`, which called embed dues routes removed in PLA-590 ([ADR-040](../../docs/decisions/040-embed-dues-givebutter-wrap.md)), is gone (playa-0i3qp.11.10)
- [x] Kitchen menu/schedule + camp inventory exposed via `/api/v1` (PLA-1104)
- [x] Budget line items + year financial rollup exposed via `/api/v1` (PLA-1105)
- [x] Vendors, ticket tracking, scholarships, meetings, and onboarding checklist exposed via `/api/v1` (PLA-1106)
- [x] Camp documents/content editor already exposed via the public API; Google Drive is not — Drive is a specific admin's personal Google account, and camp API credentials identify a camp, not a person (PLA-1108)
- [x] Camp tasks + member check-in/out exposed via `/api/v1` (PLA-1103)
- [x] Logistics dashboard + vehicle-pass tracking exposed via `/api/v1` (PLA-1107)
- [x] Export, reports, and audit log exposed via `/api/v1`; settings already on `GET /org` (PLA-1109)
- [x] Anyone can reach the platform owner through `playaos.app/support` without an account. A camp site can link there with `?camp=<slug>` so the request names the camp, and the visitor is told it was sent only once the email is queued (`POST /api/public/support-requests`)
- [x] Public gift-layer routes for my listings, my camps, packing sources/status (PLA-1111/1112)
- [x] Member groups on `/api/v1`; tags already existed (PLA-1113)
- [x] api-client + MCP coverage for contacts, notifications, payments list, accounts, documents, shelters, bikes (PLA-1114–1117)
- [x] A member-facing app cannot over-fetch: endpoints that return one member's own data require that member's token and fail with 401 without it; non-admin members are pinned to their own records, admins see the camp (PLA-1195)
- [x] `GET /members/{id}` carries an admin-only projection: an admin caller gets the editable profile fields the camp admin member editor needs (t-shirt size, dietary restrictions, referral, birthday, …); a member fetching themselves keeps the curated shape. Credentials (calendar feed token, referral code, push tokens) are never included (PLA-1312)
- [x] `GET /members` summaries carry the camp-year context both the directory and the admin members table need — `directoryNameDisplay`, `yearsAttended`, and this year's attendance — and an admin caller additionally gets `phone`, `adminRoles`, `invitedAt` and the shelter state (PLA-1312)
- [x] `GET /members` supports the members-table list contract: `offset` pagination (mutually exclusive with `cursor`) with a `total`, plus `q` search, `sortBy`/`sortOrder`, and an `attending` filter against the org's active camp year (PLA-1312)
- [x] `GET /admin/applications` serves the camp admin applications list contract: the member-safe shape plus the applicant `phone`, the referrer's name, and admin-managed metadata, with `status`/`year`/`virginBurner`/`hasReferral`/`q` filters. The member-scoped `GET /applications` stays member-safe (PLA-1322)
- [x] `GET /admin/applications/capacity` serves the admin capacity badge: `{ current, limit, atCapacity }` for an explicit year or the org's active camp year, sharing the primitive the approval-time gate uses (PLA-1328)
- [x] `GET /admin/applications/{id}` carries the applicant `birthday` plus the application's `socials`, `interviewerNotes`, and `interviewRedFlags`, so the admin detail page can read through the facade. The member-scoped projection still omits them (PLA-1332)
- [x] `GET /admin/dues/status`, `GET /admin/dues/summary`, and `GET /admin/dues/payors` serve the admin dues page's `member_dues_status` / `dues_summary` views and dues-type payors, defaulting to the org's active camp year (PLA-1336)
- [x] `GET /audit/email-logs` returns the recipient's `userName`, and `@playaos/api-client` exposes `audit.emailLogs` / `audit.webhookLogs`, so the admin audit page can read through the facade (PLA-1338)
- [x] `GET /onboarding/checklist` returns item `priority`, and `GET /onboarding/custom-items` serves a member's own custom checklist items, so the member checklist can read through the facade (PLA-1340)
- [x] `GET /logistics/breakdowns` bundles the RV amperage, shelter distribution, and t-shirt size views, and `@playaos/api-client` exposes `logistics.summary` / `.headcount` / `.unsureDates` / `.breakdowns` (PLA-1342)
- [x] `GET /reports/build-strike` serves the build/strike availability report, `member_dues_status` carries `has_logged_in`, and `@playaos/api-client` exposes `reports.dashboard` / `.buildStrike` (PLA-1343)
- [x] `GET /bookkeeping/years` and `GET /bookkeeping/export-preview` serve the bookkeeping hub's camp-year list and export preview counts, and `@playaos/api-client` exposes `bookkeeping.years` / `.exportPreview` (PLA-1345)
- [x] `GET /meetings` returns each date option's `rsvps` with the member name, and `@playaos/api-client`'s `MeetingDateOption` carries them (PLA-1354)
- [x] `GET /meetings` returns `createdAt` and orders newest-created first, matching the camp meetings page and the playa-os portal loader (PLA-1355)
- [x] `GET /members` summaries carry the display-safe `is747Alumni` flag the camp directory renders as its 747 badge (PLA-1189)
- [x] `GET /members` accepts multi-value `roles`/`statuses` (comma-separated), so the admin members table's "all" (admin+member, active+inactive) is expressible over v1 (PLA-1189)
- [x] Notifications can be listed per recipient (PLA-1195)
- [x] A member token that carries an OAuth `client_id` is honoured only when that client is a live `oauth_clients` row in the API key's org; tokens from any other (e.g. self-registered DCR) client get 403. Plain session tokens are unaffected (PLA-1381, [ADR-102](../../docs/decisions/102-waffles-playaos-oauth-sign-in.md) change 3)
- [x] Org API key auth and the abuse rate limit run once per `/api/v1` request even though domain routers mount at `/` with shared `use("*")` middleware — the limit is not diluted by mount order (PLA-1207). There are no plan tiers. The limit is per API key, not per org ([ADR-136](../../docs/decisions/136-api-abuse-controls.md)): `DEFAULT_KEY_REQUESTS_PER_MINUTE` (600/minute, `packages/db/src/rate-limits.ts`) unless the key's `api_keys.rate_limit_per_minute` overrides it, so one leaked or busy key cannot 429 the camp's other keys. First-party camp-site keys are set to 3,000/minute
- [x] An org may hold at most 10 active (not revoked, not expired) API keys, enforced by a database trigger on every write path; creating an 11th shows "You can have at most 10 active API keys. Revoke one first." (ADR-136)
- [x] `/api/v1/openapi.json` and `/api/v1/docs` are public (no API key); every other `/api/v1` route still requires one ([ADR-136](../../docs/decisions/136-api-abuse-controls.md))
- [x] Failed API key authentication is throttled per client IP: 20 failures (missing header, malformed, unknown, revoked or expired key) in 5 minutes and that IP gets 429 + `Retry-After` for the rest of the window, without a database lookup. A key the instance already validated is not blocked by its IP's failures. Each failure logs `api_key_auth_failed`; the trip logs `api_key_auth_throttled` and sends one Sentry message ([ADR-136](../../docs/decisions/136-api-abuse-controls.md))
- [x] Authenticated admin and member writes that ADR-087 moves off embed are published on `/api/v1` (org key + `X-PlayaOS-Member-Token`): members create/patch/self, applications transition/annotations, dues/org/announcements, givebutter, scheduling/calendar/booking-tokens, shift signup cancel. Embed-admin and embed member-write paths remain as deprecated aliases; `@playaos/api-client` prefers v1 when `withMember()` is used (PLA-1203)
- [ ] Every operation a camp-facing app needs that is **not on ADR-087's retained-endpoints table** is reachable over one published surface with one credential pair. The retained set is named as exceptions rather than counted against it: the public flows (waiver sign, anonymous application submit, token booking), the public `/config` and `/commitments` reads, and the authenticated `/directory` and `/dues/me` embed widgets, which keep camp key + Bearer on `/api/embed/v1` — PLA-1203 promoted the admin and member write sets onto `/api/v1`; residual work is consumer cutover and later alias removal (PLA-1194 → PLA-1196)
- [x] Every operation `@playaos/api-client` exposes on the embed surface resolves to a mounted handler with a matching verb, enforced by a static guard rather than discovered in production (PLA-1199)
- [x] In-house fleet rental cancel is reachable as `DELETE /members/bikes/{rentalId}` under the camp key + member token (PLA-1232 / gap G10)
- [x] In-house fleet `GET /bikes/{id}` is registered so `@playaos/api-client` `bikes.get` no longer 404s; a static pin guards that path↔client pair (PLA-1206; full v1 SDK↔route parity still open)
- [x] Admin in-house bike reads expose camp-owned inventory, active bike types, and non-terminal rentals for an explicit camp year through admin-role-guarded `/admin/bikes/*` routes and `@playaos/api-client` methods
- [x] Camp packing-layer `GET`/`PUT /packing/camp-items` (admin-only, slug identity) with `@playaos/api-client` wrappers (PLA-1204)
- [x] Admin camp packing category writes and slug-based camp-item deletion on `/api/v1`; standalone UUID slugs normalize to lowercase for shared write locks and tracking cleanup across all years, while template-override deletion preserves curated-item tracking. Waffles write cutover remains separate.
- [x] Published package `.d.ts` files never list a type-only export without the `type` modifier: a build-output guard fails when an `export { … }` name is absent from its sibling `.js`, so the SDK cannot typecheck an import that throws at runtime (PLA-1149)
- [x] SAP (Special Access Pass) allocation, day allocations, and assignments exposed on `/api/v1` — admin-only, active-year-derived, with `@playaos/api-client` wrappers (PLA-1202, gap G14). Day-allocation slot reduction and assignment writes serialize on a `SELECT ... FOR UPDATE` of the day row, and an assignment (create or moved arrival date) is refused with a conflict when the day is already full, so `slotsAvailable` is an enforced cap and a concurrent create cannot defeat the slots-vs-assigned check (PLA-1233). Manual Google Contacts sync (gap G15) stays portal-only with a personal Google token. Approval-triggered sync is deferred past the flip (PLA-1390) and will use a camp-level credential in a background job, as recorded in [ADR-103](../../docs/decisions/103-waffles-cutover-open-decisions.md)

- [x] Every waffles-admin route (194: 66 admin, 27 member, 78 api, 23 other) carries a `parity | gap | defer | drop` status, so later phases execute against a frozen list instead of re-deriving it (PLA-1176)
- [x] A camp's vendor bike rentals are reachable over the versioned API as their own bike-rentals resource, separate from the in-house bike fleet, and the published client wraps them. That covers the catalog, the waiver, a member's reservation request, reservations, and members who want a bike but have none. A reservation request is only ever for the member making it. Reservations follow the member-token rule above: an admin sees the camp, a member sees their own. A camp without vendor rentals switched on is refused (PLA-1180)
- [x] Versioned API exposes tag assignment counts on `GET /tags` and an admin-authenticated bulk assignment read on `GET /tags/assignments` for camp-facing applications (PLA-1189 follow-up)
- [x] Admin shift planner reads use `GET /shifts/admin` for notes, duration, assignment flags, and org-scoped attendee name/dietary restrictions, plus `GET /shifts/types` so unused types stay selectable; `@playaos/api-client` exposes both. Waffles consumer cutover remains separate, and writes still use its legacy Supabase client.
- [x] Admin-authenticated `GET /documents` and `GET /documents/{id}` expose document content/file metadata and signature counts; `GET /documents/signatures` exposes paginated member-linked signatures with org-scoped profile joins. Active profile totals reuse `GET /members?status=active` (documents cutover).

- [x] Developers can browse every published REST operation and supported scope, and copy consistent setup instructions containing credentials they have just generated (PLA-1323).
- [x] The Waffles cutover operations are on `/api/v1`, wrapped by `@playaos/api-client` 0.55.0. They cover:
  - scheduling settings and the interviewer calendar feed;
  - token booking;
  - admin camp settings, important dates, Givebutter catalog and widgets;
  - the `/email/*` admin routes (recipients, broadcasts, history, delivery and retry, contacts setup and sync, invitation-claim release);
  - `/notifications/dispatch` and `/history`;
  - the application workflow, workflow options, activity and messages;
  - scholarship stats, refresh and admin page;
  - member admin operations, import, detail, history and export;
  - shelter, shift, bike, payment and bookkeeping operation routes;
  - member self routes.
- [x] The interviewer calendar feed accepts only its opaque token. The token is stored server-side, scoped to the API key's camp, and valid only while its holder is an active admin. Reading the feed requires `applications:read`.
- [x] `apps/docs/openapi.json` covers every cutover operation (regenerated with `pnpm export-openapi`; `--check` and `pnpm generate:docs --check` pass), including the invitation-claim release route wrapped as `emails.releaseInvitationDelivery`.
- [x] `GET /events` lists the key's camp's events (`status` filter, default `published`; `id`, `name`, `status`, dates, timezone) on `org:read` with no member token. `POST /photo-exports` now requires an `eventId` from that list and rejects the removed `year` with 400 (playa-0i3qp.11.4.5)

## Burning Man reference discovery

Official Burning Man camp/event/art discovery is now assistant-only. Historical reference-data endpoints return an explicit retirement response; camp-owned events, directory, marketplace and packing interfaces remain supported.

## Cutover acceptance

- Existing camp workflows retain their authorization, annual state, notifications, editable contracts, and signed records when their backend changes.
- A failed request cannot silently write to a different backend.
- Production migration requires source-data reconciliation and operational acceptance; code readiness alone is insufficient.

## Final Waffles web contracts

Verified member/admin v1 adapters cover account-owned packing organizers, seven-tab export,
summer-camp attendees/presentation, webhook matching/replay, booking calendar lookup, bike-interest
readiness and conservative camp-account remediation. Account remediation never deletes a global
Auth identity or silently cascades unrelated history. The SDK release supplies the same contracts.
The API exposes the org's active camp year; selected years take precedence over server-clock dates.
See [decision 044](../decisions/044-waffles-cutover-open-decisions.md), the
[readiness runbook](../../docs/runbooks/waffles-final-cutover-readiness.md) and
[packing/storage guide](../../docs/guides/waffles-packing-storage-import.md). Production evidence is
separate from passing adapter tests.

## Member attendance history

- Members can save profile details and personal attendance history together.
- Deselecting a past year preserves its travel and ticket records; future attendance planning remains intact.
- History cannot claim future years, and one camp's history update cannot affect another camp.
- An explicit annual attendance choice takes precedence when supplied with a history update.

## Event scope (ADR-132)

Event-scoped operations accept an explicit event: `eventId` on `/api/v1` and MCP, `event_id` (and the `event-id` element attribute) on embed. The legacy `year` keeps working:

- A year with no event keeps the annual behavior unchanged.
- A year with exactly one event uses that event.
- A year with several events fails with 409 `EVENT_REQUIRED` and lists the candidate events, so the client can retry with `eventId`. The API never aggregates or picks one.
- An `eventId` from another organization is not found, and a `year` that disagrees with the `eventId` is rejected.

Bookkeeping years, close-year and rollover, inventory, photo exports, the Burning Man reference catalog, personal packing and directory `yearsAttended` stay year-based. The shared rule is implemented; route, client, embed and MCP adoption follow in `playa-0i3qp.11.3`.

`POST /admin/bookkeeping/operations` runs the camp-year lifecycle. `rollover` starts the next year and makes it active, so a client that sends `close` then `rollover` ends with an active year. `close` with `startNext: true` does both in one transaction. `activate` makes a planning year active. When a started year has to stay in planning, `activationBlocker` says why: at the top level for `rollover`, in `next` for `close` with `startNext` (ADR-132, 2027-01-01 update).

The embed member directory (`GET /api/embed/v1/directory` and `/directory/{memberId}`) takes optional `eventId` and `year` and resolves them by the member embed rule (playa-0i3qp.11.73). With neither, it reads the configured camp year and returns 400 when none is configured, never the server clock. A year with several published events returns 409 `EVENT_REQUIRED`. Access needs paid base dues in that scope; admins always have access. The `attending` filter, arrival and departure follow the scope. Profile status is not checked, as in the portal directory. Admin-team titles use the scope's year, and the history badges stay year-based.

`GET /bike-rentals/interested-not-reserved` takes `eventId` or `year`. For an event it reads `camp_participation_details` interest and drops declined, cancelled and not-attending participations. An event reads its own rows only: it never falls back to `member_camp_years`, on the year's main event or any other (playa-0i3qp.25). Admin year edits (bike interest, attendance, arrival, departure) also write the year's main event: `event_participations` and `camp_participation_details`, in the same transaction, only when the member already has a participation there and the year maps to exactly one event (playa-0i3qp.24). Arrival and departure are written only as a pair that keeps `arrival_date <= departure_date`: the admin's explicit dates are checked against the event first, and carried pre-edit dates are added only if the pair stays valid. A skipped date logs an `event_dates_sync_skipped` warn with a `reason`, and the annual edit still succeeds. Rows saved before that change were copied by the canonical event backfill, and a production check on 2026-11-18 found none left to copy, so the interim read fallback is gone; attendance and arrival on the event path come only from `event_participations`. Remaining gap: the member profile form with `campLogisticsEnabled=false` and an event selected writes bike interest nowhere. With no scope it uses the configured active camp year and fails with 400 when none is configured, never the server clock. Its DustJunkie reservations are fetched camp-wide, so matching is against every camp reservation even when one event is named. An undated event (no start date) needs an explicit `year`: without one the route returns 400 asking for `year`. With no legacy mapping it accepts any year; a mapped undated event accepts only its mapped year (playa-0i3qp.22).

Logistics, reports and bookkeeping reads take `eventId` or `year` (playa-0i3qp.11.3.8). `GET /logistics/summary`, `GET /reports/dashboard`, `GET /reports/build-strike` and `GET /bookkeeping/summary` require one of them, and sending neither is 400, never a defaulted year. For an event they read that event's own figures: build and strike windows, daily headcount, vehicle passes, attendee gaps, applications, dues, shifts, shelters, budget and vendors. Member, admin and open-invite counts on the dashboard stay organization-wide. `GET /logistics/headcount` and `GET /logistics/breakdowns` with no scope resolve the active camp year like `year=<active year>`: its single event reads that event, several events are 409 `EVENT_REQUIRED`, a year with no event (or no active year configured) keeps the active-year views. A year-only request with no event must be the active camp year, because the annual views hold no other. `GET /logistics/unsure-dates` with no scope still lists every year. `GET /bookkeeping/export-preview` with no scope resolves the operational year like a year-only request. `POST /admin/bookkeeping/sheets/sync` takes the scope as query parameters: for an event it exports that event's participants, shelters, shift signups, dues, headcount and menu to all seven tabs, and refuses an ambiguous year before clearing any tab. With no scope it resolves the active year the same way: a single event exports that event, several events are 409 before any tab is cleared, and no active year is 403 `SHEETDB_NOT_ENABLED`. Responses carry `eventId`, which is null on the annual path.

## Related

- [Decision: API abuse controls](../decisions/072-api-abuse-controls.md)
- [Decision: Event scope on published contracts](../decisions/067-event-scope-on-published-contracts.md)
- [Decision: Consistent member-name search](../decisions/063-consistent-member-name-search.md)
- [Pattern: Member-name search](../knowledge/patterns/member-name-search.md)

- [Pattern: Three-tier UI](../knowledge/patterns/ui-kit-three-tier.md)
- [Anti-pattern: Downloaded original as replacement](../knowledge/anti-patterns/downloaded-original-as-replacement-file.md)
- [Decision: Member-self original photo recropping](../decisions/061-member-self-original-photo-recropping.md)
- [Decision: Public application receipts](../decisions/059-public-application-receipts.md)
- [BRC public applications](../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)
- [BRC administration](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)

- [Decision: Shared portal components](../decisions/058-shared-camp-portal-components.md)
- [Decision: BRC identity](../decisions/047-brc-api-identity.md)

- [Decision: On-demand Burning Man MCP cache](../decisions/044-burning-man-mcp-cache.md)

- [Pattern: Member-visible documents](../knowledge/patterns/member-visible-documents.md)


- [Decision: Durable broadcast preparation](../decisions/052-durable-broadcast-preparation.md)
- [Decision: Self-only mobile member dashboard](../decisions/049-mobile-member-dashboard.md)

- [Decision: Mobile notification inbox](../decisions/048-mobile-notification-inbox.md)

- [Decision: Member-safe mobile directory](../decisions/047-mobile-directory.md)

- [Decision: Waffles cutover compatibility](../decisions/042-waffles-cutover-compatibility.md)
- [Decision: waffles-admin signs in through PlayaOS OAuth](../decisions/043-waffles-playaos-oauth-sign-in.md)
- [Decision: Waffles cutover open decisions (D1, D4, D5, D6)](../decisions/044-waffles-cutover-open-decisions.md)

- [Decision: Generated Developer Documentation](../decisions/039-generated-developer-documentation.md)
- [Decision: First-party Developer Documentation](../decisions/041-first-party-developer-documentation.md)

- [Waffles ↔ PlayaOS API coverage](../../docs/plans/waffles-api-coverage.md)

- [Decision: Member Token Alongside Org Key](../decisions/028-api-member-token-alongside-org-key.md)
- [Decision: Authenticated Writes Move to /api/v1](../decisions/029-authenticated-writes-move-to-api-v1.md)
- [Decision: Per-Camp Integration Config Without Credentials](../decisions/030-per-org-integration-config-without-credentials.md)
- [Project Intent](project-intent.md)
- [Decision: API Paradigm](../decisions/010-api-paradigm.md)
- [Decision: Waffles Consumes the Public API](../decisions/027-waffles-consumes-the-public-api.md)
- [Decision: waffles-admin's PlayaOS Backend Facade](../decisions/037-waffles-playaos-facade.md)
- [Feature: Multi-Tenancy and Org Context](feature-multi-tenancy.md)
- [Feature: Membership Lifecycle](feature-membership-lifecycle.md)
- [Pattern: Zod Boundary Validation](../knowledge/patterns/zod-boundary-validation.md)
- [Anti-pattern: Personal OAuth via Org API Key](../knowledge/anti-patterns/personal-oauth-via-org-api-key.md)

- [Decision: Member attendance history](../decisions/046-member-attendance-history.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-10-07 (Waffles cutover operations on `/api/v1`, server-only calendar feed token); 2026-10-06 (admin in-house bike reads); 2026-10-06 (documents admin read contract); 2026-10-05 (admin tag counts + bulk assignments read); 2026-10-05 (PLA-1323 first-party developer docs); 2026-09-28 (PLA-1149 tsdown type-only export guard); 2026-09-28 (PLA-1233 SAP slot-reduction/assignment-write serialization); 2026-09-15 (PLA-1202 SAP on `/api/v1`, gap G14; G15 contacts sync resolved as portal-only, no code); 2026-09-15 (PLA-1232 fleet rental cancel on `/api/v1`); 2026-09-15 (PLA-1203 embed-admin + member writes → `/api/v1`); 2026-09-14 (PLA-1204 camp packing camp-items); 2026-09-14 (PLA-1206 fleet `GET /bikes/{id}`); 2026-09-14 (PLA-1207 idempotent v1 middleware)
- **Updated**: 2026-10-09 (WAF-380 nondestructive attendance history)
- **Updated**: 2026-11-05 (ADR-132 adopted by logistics, reports, bookkeeping and sheet sync)
- **Updated**: 2026-11-10 (anonymous application submits never reuse an existing profile — playa-0i3qp.11.76; waiver status and PDF reads require ownership or the signingToken — playa-0i3qp.11.75; SDK dues widgets select by explicit eventId or annual year, DuesPaymentWidget removed — playa-0i3qp.11.10)
- **Updated**: 2026-12-25 (ADR-136 per-key rate limits and failed-auth throttle)
- **Updated**: 2027-01-01 (bookkeeping operations: `activate`, `close` with `startNext`, `activationBlocker`)
- **Updated**: 2027-01-01 (public support requests go through `/api/public` and the email queue)
- **Status**: Active (already implemented)

## Related camp consumers

- [Feature: Branded camp websites](feature-camp-websites.md)
- [Decision: Camp sites share the workspace](../decisions/046-camp-sites-workspace.md)
