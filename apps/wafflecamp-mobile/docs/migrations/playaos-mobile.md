# PlayaOS mobile migration

Tracking: WAF-378 through WAF-383. Implement related mobile changes on one branch and consolidate
review into one mobile PR where practical. Backend API gaps may require a separate backend PR.

## Burn retirement (WAF-382)

City-wide discovery, maps, events and syncing are retired. Camp schedules, shifts, packing and the
camp countdown remain. Old Burn tab links select Camp; old discovery detail links explain retirement.
Downloaded Burn collections and their sync metadata are removed on startup. Existing discovery
favorites remain in AsyncStorage on the device; this release does not delete them or sync them.

This change does not stop or delete shared backend ingestion. Before retiring the Waffles-only
`sync-burn-data` function or cron, verify supported older installations tolerate its absence and check
other consumers. Refresh store screenshots that still advertise Burn discovery before submission.

## Remaining migration gates

- WAF-378: verify production embedded/OTA API hosts and retain an independent legacy client backend.
- WAF-379: native auth, refresh/logout, camp/profile identity and global deletion confirmation.
- WAF-380: replace retained direct database access with tenant-scoped API contracts and active camp year.
- WAF-381: reconcile pending offline writes and translate identifiers before switching backends.
- WAF-383: push registration, calendar identifiers, checkout/document flows, preview native verification,
  compatible production runtime release and adoption evidence.

Main pushes can automatically publish production OTA updates or trigger production builds. Validate
preview first. Do not merge or publish a partial migration as a completed backend cutover. Publishing an
OTA does not prove all installed devices updated; maintain compatibility for older clients.

## Native authentication client (WAF-379)

`lib/auth/playaos.ts` implements the public OAuth authorization-code flow against the hosted
`/oauth/authorize` and `/oauth/token` facade with S256 PKCE. It verifies the exact callback URI,
state, transaction age and single-use code exchange before saving credentials. Tokens and pending
transactions use the existing chunked SecureStore adapter with independent keys; legacy Supabase
session keys are untouched. Refreshes coalesce to avoid rotation races, preserve credentials on
transient errors and cannot restore a session after sign-out. `/api/member/whoami` supplies the
verified camp profile identity; JWT metadata is not an authorization source.

This client is not yet wired to production sign-in. Register a public client bound to Waffles and
allowlist `wafflecamp://auth/playaos/callback` exactly before a native preview smoke test. Set the
explicit HTTPS member adapter host; do not bundle an org API key. The existing web confidential
client must not be reused by native mobile. Native UI/session restoration will be connected alongside
camp API migration so canonical credentials are never sent to legacy queries.

Remaining authentication verification: actual Apple/Google/email flows through hosted login, process
restart during browser authorization, device secure storage, first-time applicant bootstrap, account
continuity and server-side global deletion confirmation. Browser PKCE unit tests are not native smoke
tests. Supabase OAuth server flow reference:
https://supabase.com/docs/guides/auth/oauth-server/oauth-flows

## Member API work started (WAF-380)

Notification topic preferences now PATCH `/api/member/notifications`; Community Updates consent
PATCHes `/api/member/preferences`. The server binds writes to the authenticated member and owns
consent timestamps. Profile reads now use the member profile, topic preferences and communication
preferences APIs.
Photo URLs retain the selected backend's origin; canonical photos are never rewritten to legacy
storage. Failed preference reads fail the query rather than fabricating consent. New profile/travel/history writes and versioned profile replay now use the guarded API contract.
Original queued entries remain legacy until identifier reconciliation; ticket-specific writes
have no live form yet.

The existing adapters are not full mobile parity: application/payments return the explicit
legacy-host-required response in PlayaOS mode. Dashboard parity and native adoption are implemented locally under ADR 0015; profile/social/travel adapter parity is implemented on
the backend migration branch. Ticket confirmation keys are supported by the old query/queue payload
but have no canonical member write contract yet (no live form currently submits them). Audit pending
payloads before retiring that path. Directory filtering/detail and the notification inbox now have API adapters on the local migration branches. The
`notifications` endpoint handles preferences, not notification inbox rows. The canonical
`/notifications/seen` contract advances a whole-inbox high-water mark; it cannot substitute for
the native per-message read state. Preserve individual read behavior when migrating that boundary. Account identity comes
from `whoami`, not profile ID inferred from JWT metadata. Resolve these gaps in one consolidated
server adapter change if possible, alongside the mobile PR, before enabling native PlayaOS sign-in.


## Offline replay safety (WAF-381)

Flushes coalesce across hook instances. Each successful mutation is removed from the latest stored
queue immediately, preserving entries enqueued while a request is pending. Replay stops at the first
failure so an older edit cannot later overwrite a newer successful edit. Unknown mutation kinds stay
queued for a compatible app version. Clearing the queue invalidates the current replay generation;
its completion cannot restore entries or dispatch the rest of the cleared snapshot. A replacement
queue waits for that request to finish, then replays its own entries and returns its own count. A profile replay
also checks this generation before its second legacy write. An already dispatched server request
cannot be canceled by clearing local storage.

Reconnect/setup failures are caught; completions from a signed-out or unmounted session do not show
success messages or start cache invalidation for a replacement session. Existing explicit sign-out
queue clearing remains; this change does not introduce a new clearing step during backend migration.

The queue still contains legacy profile, packing, shelter and shift identifiers. Its captured camp
year and older profile keys remain intact and replay against legacy contracts until reconciliation is
implemented. Before enabling native PlayaOS sign-in, bind entries/cache to account and backend,
translate retained IDs, and preserve or explicitly resolve entries without a canonical write contract.
The server attendance-history prerequisite is committed locally: PlayaOS `4509291b3` and
Waffles Admin `39f61507`. Profile PATCH accepts optional `yearsAttended`; selected years change
attendance flags without deleting annual travel/ticket records. Canonical profile/history saves use
one transaction, future RSVP planning is separate, and explicit annual attendance takes precedence.
The API must be deployed before new clients send this additive field.

Cleared-string normalization is implemented and tested in `lib/services/profile-payload.ts`.
It excludes read-only and separate preference fields and explicitly clears removed social handles.
The adapter is now wired to live save hooks. `profile/edit` no longer calls a separate history synchronizer.
New API replay captures the authoritative annual target and binds queued writes to their account,
profile, backend and API host. Older calendar years and legacy identifiers are never translated.

The companion profile endpoint now returns `profileYear` and `profileBackend`; canonical reads
resolve the active camp year and pin the read to that target even without an annual row.
Optional PATCH `year` pins annual saves on both backends; omission retains existing defaults.
Mobile preserves this optional metadata; new save hooks and versioned profile mutations use it, while original queued entries remain legacy.
Deploy the additive endpoint before enabling API profile writes; do not guess metadata for old hosts.

Annual-target prerequisite committed locally: Waffles Admin `7482ffd1`; mobile read-model
preparation `4c678ed`. Backend verification: 537 files / 7,498 tests, full-source Biome,
TypeScript and production Next.js build passed. Mobile: 128 files / 1,359 tests, lint,
TypeScript and Context Mesh checks passed. Neither commit is deployment evidence.

## Bound profile API saves and replay (WAF-380 / WAF-381)

New profile/annual/history saves use one `/api/member/profile` PATCH. Nullable clears are normalized;
attendance response and attendance history are included. No separate direct history write follows an
offline queue result. The current runtime is still legacy Supabase authenticated; OAuth activation is
not part of this change.

Profile GET advertises `profileWriteVersion: 1` when server-side expected-profile/backend guards exist.
Mobile stamps the API host on cached profile reads. New `profile-api-v1` entries capture that host,
authenticated subject, verified profile ID, backend, year and normalized patch. Replay checks session,
host, server profile/backend/capability and queue generation, then sends the captured year plus
`expectedProfileId` / `expectedBackend`. The server rejects transition mismatches with 409 before any
write. A changed active year does not retarget the edit. Missing capability/metadata prevents saves
on an older host instead of silently discarding fields or guessing a year.

Older queue kinds retain their IDs, payloads and years; all old replay now requires a legacy backend
preflight. Entries blocked by a backend/host/account mismatch remain pending and stop FIFO replay.
Legacy ticket-bearing entries are not translated. Automatic ID reconciliation remains unsupported;
manual review/export/removal is now available. Other-kind account binding and the remaining API
parity/native auth gates are still open. Existing sign-out/account-change
queue cleanup remains. Deploy the guarded API before releasing these mobile changes.

Bound saves committed locally: mobile `f25ecab`, companion write guards `5a7ee03d`.
Mobile verification passed 129 files / 1,391 tests with coverage thresholds intact, lint,
TypeScript, Context Mesh validation and local iOS Hermes export. Companion verification passed
537 files / 7,502 tests, TypeScript, full-source Biome and production Next.js build. These commits
remain on the existing migration branches; deploy the companion guards before mobile activation.

## Manual pending-edit recovery

The root sync gate shows pending work even online. Review is available outside onboarding routes:
export the original JSON payloads through the native share sheet, retry guarded replay, or confirm
removal of a single edit after re-entering it or deciding it is no longer needed. Unknown kinds and
captured years are preserved in exports; identifiers are never guessed. Selective removal waits for
active replay and preserves newly appended edits. Existing sign-out/account-change cleanup remains;
the dialog instructs members to export before sign-out. Local Hermes export does not verify the
native share sheet on a device. No backend activation or native release is included.

Recovery verification: 131 test files / 1,404 tests passed, with statements 94.09%, lines 95.41%,
branches 90.52% and functions 95.92%. Lint, TypeScript, Context Mesh validation (45 pages,
426 local links, 16 source excerpts) and local iOS Hermes export passed. No device or deployment
verification is claimed.

## Shift reads through the member API (WAF-380)

Available and assigned shifts now GET `/api/member/shifts` using the requested view and explicit
device-local date. Both queries require a signed-in account and keep identity-scoped keys. The
request boundary normalizes nullable fields while preserving server shift/signup IDs, counts,
capacity and eligibility. Missing times stay blank and do not create device calendar events.
Canonical eligibility uses the server's organization active year; mobile does not select a camp
profile or infer canonical IDs from its auth subject. Read errors propagate without legacy fallback.

The companion legacy adapter now fails profile, annual-travel and signup lookup errors instead of
fabricating permissive eligibility or an empty signup list. Missing annual rows remain valid. Assigned shifts with missing types remain readable (`type: null`), matching the prior native
query behavior. Both canonical view contracts and authentication/API rejection are covered by adapter tests.

Shift signup/cancellation already use the API and remain unchanged. Old queued shift entries still
lack account/backend binding, and device calendar identifiers still need reconciliation before
canonical native activation. Directory helper queries for shift types remain legacy; this change
only removes the available/assigned-shift read boundary. No backend activation or native release.

Mobile verification: 131 files / 1,397 tests passed with coverage gates intact (statements 94.11%,
lines 95.40%, branches 90.61%, functions 95.91%). Legacy row-mapping tests were replaced by API
contract tests. Lint, TypeScript, Context Mesh validation (45 pages, 430 local links and 16 source
excerpts), and local iOS Hermes export passed. These are local checks, not device acceptance.


## Directory reads through a safe member contract (WAF-380)

Crew, shelter-invite lists and member details now GET `/api/member/directory` through the authenticated
API client. Name/playa-name, nearby city, attendance and optional relation filters run on the server
before pagination; the server total drives next pages. Detail uses an exact profile-ID filter, not a
private profile endpoint. Non-admin names follow the companion's existing abbreviation convention;
private contact/admin fields are omitted and socials require opt-in. Native details currently display
name, photo, city, bio and attendance history; no private-contact feature is removed from that screen.

Canonical mode requires verified camp membership, fixes directory roles, excludes test accounts,
uses active-year attendance/shift-type filters, and returns the same safe projection for admins.
Legacy reads retain calendar-year behavior and filter relation membership with embedded joins.
Canonical photo origins pass through; legacy storage normalization belongs to the companion host.
Mobile keys use `directory-api-v1` plus authenticated subject and API host, preventing hydration of
legacy directory rows or another account/host's data. API failures never retry direct storage.

Deploy PlayaOS ADR-106 directory mode first, the companion adapter second, then release mobile.
The companion's installed SDK 0.56 has a verified additive-query bridge; publishing the new typed
`members.directory` helper is not required for this adapter. Native OAuth remains inactive. Retained
unused `useMyShelter` / `useShiftTypes` filter helpers, other dashboard/packing reads, broader
backend/profile cache binding and queued mutation reconciliation remain open. No push/deployment,
OTA or device acceptance is claimed by local tests or Hermes export.

Directory verification: 1,378 mobile tests with coverage gates intact, lint, TypeScript, Context Mesh
validation and local iOS Hermes export passed. Companion production build and 7,537 tests passed;
canonical API production build and 2,269 affected tests passed (233 existing skipped tests).


## Inbox API reads and selective receipts — 2026-10-10

ADR 0010 moves active inbox rows, whole-inbox unread counts and individual/displayed-batch read
receipts to `/api/member/inbox`. Rows/count share a new account/API-host-scoped query; legacy
notification caches cannot hydrate it. The existing latest-100-message screen window is retained.
The companion uses ADR-107 canonical inbox/receipt endpoints, including explicit role/all broadcasts,
or the existing bearer-scoped legacy RPC/receipt path. Both return safe message metadata.

Every read returns verified profile/backend/write-version receipt context. Mobile uses it for each
acknowledgement; the companion rejects stale expectations before a write. Never substitute the
authentication subject for the profile ID, invent missing context or queue old IDs across backends.
Bulk acknowledgement sends only displayed unread IDs, and server refetch drives the actual badge
count rather than forcing zero. API errors propagate without storage fallback. Push receipt/tap and
foreground transitions invalidate the same query. The retained unused realtime hook is still legacy;
this work does not activate canonical native realtime or authentication.

Deploy ADR-107 schema/API first (PlayaOS local commit 83c66ea2d), then the companion inbox adapter,
then mobile. The companion bridge uses server-only credentials and avoids an SDK publication
prerequisite. Dashboard/packing reads, broader cache/profile/backend binding, old queued mutation
reconciliation and native provider/device acceptance remain open. No push, deployment or OTA.

Local inbox verification passed: 1,368 tests with unchanged coverage gates, TypeScript, source lint, mesh/source-example checks and iOS/Hermes export. Device/provider acceptance remains pending.

## 2026-10-10 — Visible camp-date reads

ADR 0011 moves the active camp information date hook to `/api/member/important-dates`, with
account/API-host-scoped caches and server-selected year. Canonical reads use the active operating
year; legacy reads use the calendar year. Hidden dates are excluded by the server. No native
credentials, fallback storage or offline writes are introduced. Deploy the companion endpoint first.
The dashboard aggregate still uses its legacy date query and cannot be marked migrated by this step.

Camp-date verification: all 1,361 tests and unchanged coverage gates, TypeScript, source lint,
documentation links and local iOS/Hermes export passed. No deployment or device acceptance claimed.

## 2026-10-11 — Home correctness before aggregate migration

ADR 0012 implements unavailable preparation states, independent resource availability, working
shift/camp-info navigation, coordinated Home refresh and configured-only countdowns. It retains
the existing backend boundary, requirement rules and visual assets. The new phase-aware hierarchy
and aggregate contract migration are still pending. Verification: 1,383 tests with unchanged
coverage gates, TypeScript, source lint and local iOS/Hermes export passed; device acceptance and
deployment remain separate.


### 2026-10-11 — Home briefing hierarchy
Implemented locally: one illustrated known next action, compact remaining preparation/resources,
a separate personal shift section, and expandable completed destinations. Camp greeting, configured
countdown/disco ball, and stamped surfaces remain. Unknown statuses and recovery remain visible.
No requirement policy, overall readiness score, phase inference, or backend aggregate migration changed.
Upcoming camp-date rows and organizer-update eligibility remain follow-up work.
See [ADR 0013](../adr/0013-home-briefing-hierarchy.md).


### 2026-10-11 — Upcoming camp dates on Home
Home now previews up to two visible, valid upcoming camp dates (including the member's local today)
alongside personal shifts. Each date opens Plan. Cached dates remain visible with refresh recovery.
When no upcoming Burn Week target exists, the hero labels that specific date as unconfirmed rather
than claiming all camp dates are unavailable. [ADR 0014](../adr/0014-home-upcoming-camp-dates.md)
records selection and navigation. Existing date fields have no authoritative phase/end boundaries;
at-camp/off-season priorities remain deferred. No backend cutover or deployment in this slice.


### 2026-10-11 — Member-shell identity separated from legacy preparation
Home greeting, Camp profile card, and Crew nearby-city filtering now read the existing API profile
query. Crew and Camp no longer request the legacy dashboard aggregate for identity alone. Home
keeps the aggregate only for preparation/shift status and its preparation timestamp; refresh still
settles dashboard/profile/dates/inbox reads. No fallback to stale legacy identity on profile failure.
The existing composite profile query includes topic/email preferences; separating those reads is
not part of this slice. Canonical dashboard parity and verified organizer-update priority remain
unimplemented. No endpoint, requirement policy, auth activation, push, or deployment changed.


#### Dashboard parity still required before API adoption
The companion dashboard route currently returns `legacy_mobile_host_required` on the canonical
backend. Its legacy unsigned count counts required documents without subtracting the member's
signatures; it also omits `hasPaidBaseDues`, annual attendance/profile display fields, and per-section
failure metadata consumed by Home/readiness. Directly swapping the mobile hook to this route would
regress verified status and greeting behavior. Build one parity contract across backends before
adopting it, preserving server-selected year, device-local upcoming cutoffs, and unknown states.
Inbox category/body alone does not establish organizer priority/eligibility for Home; no update tile
has been selected by guessing from message text.


### 2026-10-11 — Companion dashboard legacy contract corrected
The companion migration branch now fixes the legacy aggregate gaps described above: completed
signatures are subtracted, base-dues and annual attendance are supplied, amounts remain nullable,
and section failures are explicit JSON names. It accepts a validated `dateFrom` cutoff. Canonical
mode still rejects the endpoint without fallback; no native hook has adopted it. Canonical parity,
client failure-metadata normalization, account/host cache keys, and aggregate invalidation remain
prerequisites before replacing the direct-query hook. Companion validation is recorded there.


### 2026-10-11 — Dashboard API adoption implemented locally
The canonical migration branch now provides a verified self-only dashboard with configured active year,
scoped balance/base-dues reads, completed signature counts and independent failures. The companion bridge
serves it without legacy fallback. Native now validates the response, restores Set failure metadata and
uses account/host/local-day cache keys; signatures and existing payment-change notifications invalidate
that aggregate. The old direct-query helper remains unused by the live dashboard hook.

[ADR 0015](../adr/0015-dashboard-api-adoption.md) records deployment order: canonical API, companion,
then native acceptance. The historical prerequisite sections above describe earlier commits. No deployment,
auth activation or device acceptance is claimed. Packing scope, legacy dues-tier paths, organizer-update
eligibility and phase/readiness policy remain separate work.

## Off-season maintenance bridge (2026-10-11)

Build the JS bundle with `EXPO_PUBLIC_MOBILE_MAINTENANCE_MODE=true` to pause camp access
and replay without clearing stored edits or signing users out. The root skips the query-persistence,
auth-routing and offline-replay providers, but compatible OTA checking and reload remain available.
The splash can finish without auth initialization.

Before publishing, match the checkout/native dependencies to the actual installed binary and verify
its runtime fingerprint. iOS build records 130–132 use `e0963579a00bf0ff455773d665579cdba478f0d1`,
128–129 use `0f15c07ec593cfb7efa2f5946ae3669dc2542845`, and build 133 uses
`261c5e7a7a4b20e270385f7e876712e60acd7b83`. These records do not establish store release or
OTA receipt. Do not force these identifiers onto a bundle with different native dependencies.

A compatible update built with the flag disabled reopens the app. A mandatory store-update link
must wait until a replacement binary is confirmed available. The server's member/admin API
maintenance flag does not cover old clients' direct Supabase writes. Backend switching still needs
installed-client, pending-edit and provider/dependency acceptance.


## Remaining member API parity — 2026-10-12 (WAF-380)

Packing GET maps the server merged list into a serializable cache snapshot; `usePacking` derives
its Map lookup with `select`. Keys include the account and API host and never hydrate legacy
packing data. New shared-item statuses use `packing-api-v1`, binding the authenticated subject,
API host, verified profile/backend, writeContext version 1 and captured server year. Immediate and
queued saves share one executor; preflight stops account/backend/profile/year/host mismatches,
then the server verifies the context before dispatch. API item IDs are opaque and URL-encoded.
Old hosts may serve reads without metadata, but cannot authorize new bound writes. Old queue
entries remain unchanged and exportable, with existing legacy-only replay guards.

Personal item add/delete/status remain online-only. Server categories are used without UUID
invention; the canonical personal layer is account-global, not a historical camp-year row. New
queued status edits whose active year changes remain pending for explicit reconciliation. The
server also supplies the captured year to the canonical setter to close post-preflight races.

Dues preparation uses GET `/api/member/pay-dues`; tier selection uses existing POST
`/api/member/dues`. A successful validated `backend: legacy` response alone enables legacy
payment realtime. An exact `LEGACY_MOBILE_HOST_REQUIRED` with 410/426 offers the configured
member website's `/member/pay-dues` (EXPO_PUBLIC_MEMBER_WEB_BASE_URL; defaults to app.wafflecamp.com) in the browser, with no tokens in the URL and independent web
sign-in. Network/auth/server errors show retry and block the wizard; missing information never
becomes an unpaid/default-widget checkout. Canonical aggregate support is not invented.

Retained directory shelter/shift-type helpers use `/api/member/directory/options` with a shared
account/host-scoped cache. Shelter removal uses the existing owner-authorized DELETE API with
JSON `{ shelterId }`. API failures do not fall back to direct legacy queries.

Deployment order: canonical directory-options endpoint and SDK/bridge, companion contracts,
then native release. Native OAuth remains inactive; the API host and production backend stay
legacy until operational acceptance. Tests/export are local evidence, not installed-device proof.

The migrated packing, dues-preparation and shelter direct-query helper files became unreferenced
and are removed. Historical offline queue execution remains intact in mutation-queue.ts.


Local verification: lint (279 files), TypeScript, 139 test files / 1,444 tests pass. Coverage is
94.15% statements, 90.98% branches, 94.85% functions and 95.41% lines against unchanged
thresholds. A maintenance-enabled iOS Hermes export passes with an 11 MB bundle. This is
neither device verification nor authorization to activate native auth or flip production.

PR review regressions: pending packing statuses preserve member notes; member payment handoff uses EXPO_PUBLIC_MEMBER_WEB_BASE_URL independently of admin checkout. Lint, TypeScript, 140 files / 1,447 tests, unchanged coverage thresholds and maintenance-enabled iOS Hermes export pass.

## Workspace security hardening — 2026-10-27

PR #2194 hardens the existing legacy Supabase Google flow with PKCE/S256, cryptographic native randomness and initialization/verifier ordering tests. This is distinct from activating `PlayaosNativeAuth` or the canonical OAuth client described above. Those registration, device, backend and release acceptance gates remain incomplete. See [client security boundaries](../../context/decisions/017-client-security-boundaries.md).
