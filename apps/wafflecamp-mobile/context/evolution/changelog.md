# Changelog

## 2026-10-09 — Current state: Context Mesh added

### Existing features documented
- [Feature: Sign-in and account management](../intent/feature-authentication-and-account.md) — People can sign in, restore a session, sign out, and request account deletion. Members and applicants are directed to the appropriate experience; an account-loading failure offers recovery.
- [Feature: Camp applications](../intent/feature-applications.md) — Prospective members learn about camp requirements, complete a six-step application, save drafts, review answers, submit, and see application status.
- [Feature: Member profiles and crew directory](../intent/feature-profiles-and-directory.md) — Members maintain their profile, photo, social information, and attendance history. The crew directory supports finding campmates and opening member details.
- [Feature: Readiness and member home](../intent/feature-readiness-and-home.md) — The member home summarizes camp participation, dues, shelter, shifts, and required actions. Onboarding asks for attendance, required signatures, and missing profile information; readiness shows remaining work.
- [Feature: Camp information and travel planning](../intent/feature-camp-information.md) — Members can review camp guidance and update attendance, travel, dietary needs, emergency contacts, and container shipping details.
- [Feature: Camp shifts and planning](../intent/feature-shifts-and-calendar.md) — Members browse available shifts, sign up, cancel a signup, and view assigned shifts. Camp dates and the planning view support preparation; assigned shifts can be mirrored into the device calendar with permission.
- [Feature: Packing lists](../intent/feature-packing.md) — Members browse packing items, record item status, see packing progress, and manage personal additions. Selected status edits can wait for reconnection.
- [Feature: Shelter coordination](../intent/feature-shelter.md) — Members view their shelter, create or join a shelter, invite campmates, respond to invitations, and leave or remove a shelter where allowed.
- [Feature: Bike rental requests](../intent/feature-bike-rentals.md) — Members view bike options and existing reservation information and request a rental. Requests made without connectivity can be queued.
- [Feature: Dues and payments](../intent/feature-dues-and-payments.md) — Members review dues and payment history, select an eligible contribution tier, complete checkout, and see payment confirmation once verified.
- [Feature: Documents and signatures](../intent/feature-documents.md) — Members view required documents, preview available content, sign supported agreements, and retrieve signed or downloadable documents.
- [Feature: Inbox and communication preferences](../intent/feature-communications.md) — Members can read notifications, mark messages read, see unread counts, and manage topic preferences and Community Updates email consent.
- [Feature: Offline camp use](../intent/feature-offline-use.md) — Previously loaded information can remain available without connectivity. Selected packing, profile, shelter-response, bike, and shift edits can be queued and retried after reconnecting.
- [Feature: App navigation and appearance](../intent/feature-appearance-and-navigation.md) — Members navigate Home, Crew, Plan, and Camp, with detail pages for individual tasks. The interface adapts to light and dark appearance and shows consistent loading, error, and toast feedback.
- [Feature: Updates and failure recovery](../intent/feature-updates-and-recovery.md) — The app checks for compatible updates, offers a reload when an update is ready, and provides visible recovery for loading and unexpected errors.

### Tech stack and decisions documented
- [Decision: Mobile stack and project layout](../decisions/001-tech-stack.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Decision: Application wizard and city input](../decisions/004-application-and-city-input.md)
- [Decision: Shared MD3 theme and form components](../decisions/005-theme-and-components.md)
- [Decision: Checkout and document service boundaries](../decisions/006-checkout-and-document-services.md)
- [Decision: Native permissions, notifications, and lifecycle handling](../decisions/007-native-integrations.md)
- [Decision: Verification and Expo release workflow](../decisions/008-verification-and-release.md)
- [Decision: Existing migration boundary and discovery retirement](../decisions/009-migration-and-discovery-retirement.md)

### Patterns identified
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)
- [Pattern: Authenticated API request boundary](../knowledge/patterns/authenticated-api.md)
- [Pattern: Offline acknowledgement and replay generations](../knowledge/patterns/offline-replay.md)
- [Pattern: Step-local validation](../knowledge/patterns/step-validation.md)
- [Pattern: Guarded domain transitions](../knowledge/patterns/guarded-state-machines.md)
- [Pattern: Theme-aware style factory](../knowledge/patterns/theme-style-factory.md)
- [Pattern: Foreground/background subscription cleanup](../knowledge/patterns/lifecycle-subscriptions.md)
- [Pattern: Chunked and serialized secure storage](../knowledge/patterns/secure-session-storage.md)
- [Pattern: Reuse the same request for immediate and queued work](../knowledge/patterns/shared-request-executors.md)
- [Pattern: Normalize server rows at the data boundary](../knowledge/patterns/row-mapping.md)
- [Pattern: Classify expected errors and report actionable faults](../knowledge/patterns/error-reporting.md)
- [Pattern: Optimistic update with cache rollback](../knowledge/patterns/optimistic-cache-update.md)

### Evidence and documentation limits
- Preserve existing ADRs, including the superseded curated-metro decision; do not invent historical alternatives.
- Record the actual mixed API/direct-query data layer and inactive native OAuth foundation.
- Record discovery retirement as local branch state, preserving favorites and camp/offline data.
- Record the current release workflows, including their lack of a docs-only OTA exemption.
- Extend the existing root agent instructions and point existing documentation at the mesh.
- Migration implementation is paused for adoption. No runtime code, configuration, dependency, backend flag, PR, deployment, OTA or store release changes are part of this documentation task.
- Verified 416 local links, reciprocal feature/decision/pattern navigation, 15 verbatim source excerpts, required status sections, and feature/technical separation. All 127 unit-test files / 1,355 tests passed; lint and TypeScript checks passed. Documentation-only adoption requires no new native bundle or release, and these checks are not deployment evidence.

---
*Context Mesh added: 2026-10-09*
*This entry records the existing local branch at adoption; future changes go below.*

## 2026-10-09 — Profile PATCH adapter prerequisite

- Added an explicit writable-field adapter with sparse-write and nullable-clear regression coverage. Supplied social forms replace all four handles, including removed values.
- Profile feature behavior remains unchanged: save hooks and legacy offline payloads are not switched yet. Annual targeting and backend/account binding remain prerequisites.
- Migration work resumed after Context Mesh adoption.
- Verification: all 128 test files / 1,359 tests passed, including four payload regressions; lint and TypeScript passed. No runtime hook wiring or release occurred.

## 2026-10-09 — Preserve server profile target

- Mobile profile reads preserve optional annual-year/backend metadata from the companion API. Older hosts remain compatible; no fallback target is invented.
- Profile editing behavior is unchanged while save/replay wiring remains pending.
- Verification: all 128 files / 1,359 tests passed; lint and TypeScript passed. This is read-model preparation, with no release or device behavior change.
- Companion annual-target contract committed as `7482ffd1` after 7,498 backend tests, lint, types, and production build passed; mobile prerequisite is `4c678ed`. Recorded in the migration ledger without activation.

## 2026-10-09 — Guarded profile API saves and replay

- New profile, annual and attendance-history saves share one API request; nullable clears and attendance flags are preserved.
- Versioned offline profile writes capture account/profile/backend/host/year; old entries remain legacy and stop under PlayaOS. Cache responses carry their source API host. Guarded server capability is required.
- Removed the profile form's separate direct history sync, including after a queued save. ADR 0006 records the approach; features, decisions, patterns and agent guidance reflect current behavior.
- Production backend/native activation and legacy identifier reconciliation remain separate open gates.
- Mobile verification: all 129 test files / 1,391 tests passed with the full coverage gate (statements 94.07%, lines 95.39%, branches 90.51%, functions 95.90%). Lint, TypeScript, 421 local links / 15 source excerpts, and local iOS Hermes export passed. Bundle export is not device or deployment acceptance.
- Local commits: mobile `f25ecab`, companion guard contract `5a7ee03d` (7,502 backend tests, types, lint, and production build passed). Deployment ordering recorded in the migration ledger; nothing deployed.

## 2026-10-09 — Manual pending-edit recovery

- [Offline camp use](../intent/feature-offline-use.md): pending work stays visible online; review offers export, retry and confirmed individual removal.
- [Offline decision](../decisions/003-state-cache-and-offline.md): ADR 0007 records manual recovery without guessed identifiers or changed sign-out cleanup.
- [Replay pattern](../knowledge/patterns/offline-replay.md): removal waits for active acknowledgement and preserves current storage.
- Verification is local; native sharing, backend activation and device release remain separate gates.
- Verified 131 files / 1,404 tests with coverage gates intact, lint, TypeScript, 426 local links and 16 source excerpts, plus local iOS Hermes export.

## 2026-10-09 — Shift reads through the member API

- [Camp shifts and planning](../intent/feature-shifts-and-calendar.md): read failures remain visible; untimed shifts do not create reminders.
- [Backend boundary decision](../decisions/002-auth-and-backend-boundaries.md): ADR 0008 replaces available/assigned shift database reads with the API, preserving server IDs/eligibility and a device-local cutoff.
- [Native integration decision](../decisions/007-native-integrations.md): nullable times remain blank and are excluded from calendar synchronization.
- Shift writes and old queued identifiers are unchanged; native auth/calendar cutover verification remains open.
- Mobile verification passed 131 files / 1,397 tests with coverage thresholds intact, lint, TypeScript, Context Mesh validation and iOS Hermes export.


## 2026-10-10 — Safe directory API reads

- [Profiles and directory](../intent/feature-profiles-and-directory.md): shared details exclude private
  contacts, real names follow directory abbreviation, and real/playa-name search and nearby filters
  apply before pagination.
- [Backend boundary](../decisions/002-auth-and-backend-boundaries.md): ADR 0009 replaces active list
  and detail database reads with the member API, server-total pagination and account/host keys.
- Existing authenticated-query patterns apply; API photos keep the server origin and errors do not
  fall back to legacy queries. Retained unused filter helpers and other cutover gates remain open.
- Deployment order: canonical directory mode, companion adapter, mobile release. No activation.
- Storage/auth-button unit tests isolate telemetry imports exposed by concurrent-check cold timeouts;
  [Verification decision](../decisions/008-verification-and-release.md) records the correction without
  increasing timeouts or weakening coverage gates.
- Local verification: 131 files / 1,378 tests passed with coverage thresholds intact; lint, TypeScript, 437 Context Mesh links, 17 source excerpts and iOS Hermes export passed. No deployment or device acceptance.

## 2026-10-10 — Inbox API reads and selective receipts

- [Communications](../intent/feature-communications.md): individual/displayed-batch reads preserve newer arrivals, failures stay visible and unread counts reflect remaining messages.
- [Backend decision](../decisions/002-auth-and-backend-boundaries.md): ADR 0010 adds account/host-scoped API rows/count with verified profile/backend receipt expectations and no legacy fallback or offline receipt queue.
- Push receipt/tap and foreground transitions invalidate the shared query; confirmed bulk writes refresh server badge counts instead of forcing zero. The retained unused realtime hook remains legacy.
- Updated row mapping, query patterns and migration ledger. Deployment order remains canonical ADR-107 schema/API, companion, mobile; native auth/device acceptance remain open.

- Verification: 131 files / 1,368 tests passed. Coverage: statements 93.83%, branches 90.08%, functions 95.07%, lines 95.12%; all existing gates unchanged. TypeScript, source lint, 424 mesh links, 17 verbatim source examples and the local iOS/Hermes export passed. No device acceptance, deployment or native auth activation is claimed.

## 2026-10-10 — Camp-date API adoption

- The camp information date hook now uses visible member API dates with the server's year and new account/host caches. Nullable descriptions and ordering are preserved; errors propagate.
- [Backend decision](../decisions/002-auth-and-backend-boundaries.md) links ADR 0011. Dashboard aggregation, packing and native/device activation remain pending.

- Verification: 131 files / 1,361 tests passed with two workers after a host-load timeout in an unrelated UI test. Unchanged coverage gates passed: statements 93.83%, branches 90.06%, functions 95.09%, lines 95.11%. TypeScript, source lint, 462 context/ADR/agent/ledger links and local iOS/Hermes export passed. Device verification, deployment and native auth activation remain separate.

## 2026-10-11 — Member Home purpose and dashboard audit

- Added a [proposed Home plan](../../docs/plans/2026-10-11-member-home-purpose-and-dashboard-plan.md) grounded in the current shell, feed, readiness, onboarding, query and countdown code. It identifies misleading failure states, divergent completion rules, navigation gaps and shared aggregate dependencies. Packing hooks/components are retained, but no live native packing route was found; the plan requires a value/scope decision before migration or restoration.
- Recommended a short, phase-aware briefing with next action, commitments and a camp update, retaining the cats/stamped styling and warm voice. Required/optional semantics and phase/message configuration must be agreed before implementation.
- Existing feature intent and runtime behavior remain unchanged; the feature links to the proposed plan. Dashboard implementation is paused for this product review. Documentation links and source claims were checked; no native release or runtime verification is implied.

## 2026-10-11 — Home correctness foundation

- [Decision 010](../decisions/010-home-status-and-refresh.md) / ADR 0012 adds shared status availability in Home/readiness, keeps resources usable through dependency failures, labels preparation snapshot freshness, coordinates all Home data-source refreshes and fixes shift/camp-info destinations.
- Missing balances and failed document reads cannot produce fabricated zero/success. Non-Set cached failure metadata needs refresh before status claims. Countdown dates must be configured and upcoming. Existing character/assets and camp requirement rules are retained.
- The Home plan's remaining hierarchy, phase policy and backend migration are still pending; packing value/scope is unresolved. No push/deployment/native acceptance claimed.

- Final verification: 132 files / 1,383 tests passed, including Home/readiness UI and refresh regressions. Unchanged coverage gates passed: statements 93.84%, branches 90.40%, functions 95.11%, lines 95.13%. TypeScript, source lint, final iOS/Hermes export, 508 context/ADR/plan links and 18 verbatim source examples passed. No device acceptance or deployment performed.


## 2026-10-11 — Home briefing hierarchy

- Home promotes one known preparation action with camp artwork; remaining tasks/resources are compact.
- Personal shifts have their own section; completed preparation is expandable with existing destinations.
- Unavailable statuses remain visible; no new requirement policy or overall readiness claim.
- [Decision: Home briefing hierarchy](../decisions/011-home-briefing-hierarchy.md) and
  [ADR 0013](../../docs/adr/0013-home-briefing-hierarchy.md) record the approach.
- Validation: 132 test files / 1,386 tests pass. Coverage: statements 93.84%, branches 90.40%,
  functions 95.11%, lines 95.13%; thresholds unchanged. TypeScript and Biome pass; iOS/Hermes
  export passes. Physical-device layout and large-text verification have not been performed.
- Upcoming camp-date rows, organizer-update eligibility, phase policy, and aggregate backend cutover
  remain follow-up work. No push or deployment.


## 2026-10-11 — Upcoming camp dates on Home

- Coming up previews two visible valid upcoming camp dates, including the member's local today;
  personal shifts stay first. Rows select Plan in the existing shell, with a route fallback.
- Cached dates remain visible with refresh recovery. The hero distinguishes an unconfirmed Burn date
  from other available events. No phase inference or requirement-policy changes.
- [Decision: Upcoming camp dates](../decisions/012-home-upcoming-camp-dates.md),
  [ADR 0014](../../docs/adr/0014-home-upcoming-camp-dates.md), and
  [Pattern: Upcoming calendar dates](../knowledge/patterns/upcoming-calendar-dates.md) document this slice.
- Validation: 133 test files / 1,393 tests pass. Coverage: statements 93.86%, branches 90.46%,
  functions 95.13%, lines 95.14%; thresholds unchanged. Biome, TypeScript, and final iOS/Hermes
  export pass. 537 local documentation links checked; new pattern excerpt matches source.
- Physical-device layout checks, authoritative phase boundaries, organizer-update eligibility,
  and aggregate backend cutover remain outstanding. No push or deployment.


## 2026-10-11 — Member-shell identity via the profile API

- Home greeting, Camp profile card, and Crew nearby-city filtering use the existing API profile query.
  Crew/Camp no longer request the legacy dashboard for identity; Home retains preparation aggregation.
- API identity remains usable when preparation fails. Missing API identity uses neutral UI rather than
  falling back to stale legacy dashboard identity. Existing profile preference dependencies remain.
- Updated [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
  and feature intent; the migration ledger records dashboard parity gaps and unresolved Home-update selection.
- Validation: 133 files / 1,398 tests pass. Coverage: statements 93.86%, branches 90.46%, functions 95.13%,
  lines 95.14%; thresholds unchanged. Biome, TypeScript, and iOS/Hermes export pass.
- No backend endpoint changes, native auth activation, push, or deployment. Device acceptance remains outstanding.


## 2026-10-11 — Dashboard prerequisite ledger update

- Recorded companion legacy dashboard contract corrections and remaining canonical/client prerequisites
  in the migration ledger. No native runtime changes or new API adoption in this documentation update.


## 2026-10-11 — Dashboard preparation through the member API

- Replaced the live direct-query dashboard hook with a validated member API read and local-date cutoff.
  Restored explicit failure Sets, preserved nullable money and isolated account/host/day cache entries.
- Document signatures and existing payment-change notifications refresh preparation data. Existing
  readiness requirements and the Home briefing hierarchy remain unchanged.
- [ADR 0015](../../docs/adr/0015-dashboard-api-adoption.md), [decision 013](../decisions/013-dashboard-api-boundary.md)
  and the migration ledger record deployment prerequisites. No native auth activation or release occurred.
- Verification: 133 files / 1,399 tests pass; coverage statements 93.88%, branches 90.48%,
  functions 95.25%, lines 95.17% with thresholds unchanged. TypeScript, source Biome,
  iOS production export and changed-document links pass. Installed-device acceptance remains pending.


## 2026-10-11 — Expo 57 compatibility patches for migration review

- Updated Expo and its supported modules to the patch versions required by the PR dependency check.
  Regenerated the npm lockfile and updated stack/inventory evidence without changing SDK major version.
- The first CI retry resolved a runner npm cache failure and exposed the compatibility mismatch.
  `expo install --check` now passes. All 1,399 tests pass with coverage thresholds unchanged;
  TypeScript, source Biome and iOS production JS export also pass. Installed-device acceptance remains separate.

## 2026-10-11 — PR review corrections

- Profile and shift API caches now include the API host and a versioned namespace so legacy rows and another backend cannot hydrate these reads. Shift query keys capture the same date sent to the server.
- Travel and container forms preserve explicit clearing values through the PATCH adapter.
- Queued attendance responses remain visibly pending and cannot be submitted again; failed saves remain retryable.
- Added regression coverage for cache isolation, date boundaries, form clearing, and attendance acknowledgement. Legacy unbound queue entries remain blocked on the canonical backend under the existing replay contract.

- Verification: 135 test files / 1,407 tests pass; coverage is 93.89% statements, 90.49% branches, 95.26% functions, and 95.18% lines. TypeScript, source lint, and iOS JavaScript export pass. This is not device or production cutover acceptance.

## 2026-10-11 — Copilot checkout permissions

- Repeated custom Copilot setup checkout failures exposed a missing job-level permission. Grant only `contents: read` for its checkout step, following [GitHub setup documentation](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/customize-the-agent-environment). Runtime and feature intent are unchanged. Existing passing app verification remains applicable; the new setup workflow must confirm checkout remotely.

## 2026-10-11 — Preserve availability and attendance identity in scenes

- Crew and Plan show independent unavailable/retry states while retaining loaded content; failed reads cannot produce successful empty states. Plan refresh settles both sources on failure.
- Attendance uses the loaded server year, disables responses if it is unavailable, and restores/subscribes to pending attendance bound to account, host, profile, backend and year. Removing a matching pending entry updates the gate.
- Updated feature criteria and query pattern; regressions cover unavailable/partial scene content, retry, refresh settlement, server-year labeling, missing targets, persisted attendance and account isolation.

- Verification: all 135 test files / 1,418 tests pass. Coverage remains 93.89% statements, 90.49% branches, 95.26% functions and 95.18% lines. Targeted scene/gate regressions, TypeScript, lint and the final iOS JavaScript export pass. Full Copilot setup validation awaits its default-branch configuration update; the standalone setup workflow passes. No native/backend auth activation or device acceptance is claimed.

## 2026-10-11 — Off-season maintenance bridge

- Added a JS-only root maintenance gate that prevents camp routes, query persistence and offline replay from mounting. It preserves saved edits and keeps compatible OTA checks and reload available.
- Maintenance splash completion no longer waits for auth initialization that is deliberately not mounted. Runtime-specific OTA publication and installed-device acceptance are separate from code checks.

- Preserved query context for Paper portal content when maintenance is disabled; a root integration test covers normal persistence and maintenance startup without restoration/auth initialization. Recovery UI scrolls, reports failures and announces alerts.

## 2026-10-12 — Maintenance recovery verification

- Serialize recovery actions and skip notification navigation during maintenance.
- Preserve normal portal query context and accessible maintenance recovery.

## 2026-10-12 — Expo-compatible dependency review

- Retain the SDK-supported date picker and align Expo 57 patch dependencies in the existing grouped update.
- Verified 1,426 tests, unchanged coverage gates, lint, TypeScript, Expo compatibility and iOS Hermes export.
- Native binary validation and cutover device acceptance remain separate.


## 2026-10-12 — Remaining member API boundaries (WAF-380)

- Packing reads and new mutations use authenticated APIs; new offline status edits have verified
  account, host, profile, backend and year binding. Existing legacy queues retain their payloads.
- Packing cache snapshots are JSON-safe; the UI derives its status lookup after restoration.
- Dues preparation and tier saves use APIs. An explicit legacy-host requirement offers a website
  handoff; other failures block checkout and support retry. Only verified legacy data enables
  legacy payment realtime.
- Directory filter metadata and shelter deletion no longer access legacy storage directly.
- Existing feature intent is unchanged except honest dues recovery/handoff behavior. Native OAuth,
  API host, production backend and historical queue reconciliation remain independently gated.

Local validation: lint, TypeScript, 139 test files / 1,444 tests; coverage thresholds unchanged and passing.
Maintenance-enabled iOS Hermes export passes (11 MB bundle); no production configuration changed.

Review fixes preserve packing notes while pending and separate member website handoff from admin checkout configuration.
PR review validation: lint, TypeScript, 140 test files / 1,447 tests and unchanged coverage thresholds pass; maintenance-enabled iOS Hermes export passes (11 MB).

## 2026-10-15 — Store maintenance release preparation

Prepared app version 1.0.11 and an explicit maintenance-enabled store build profile. App Store
Connect still lists 1.0.10 build 121 as live; its runtime differs from the latest production OTA.
This entry records preparation, not successful build, submission, review approval or device adoption.

Release validation: 1,447 tests and unchanged coverage thresholds pass; lint, TypeScript, Expo
SDK compatibility and maintenance-enabled iOS export pass. Signed EAS build 135 finished successfully; App Store upload/review acceptance is tracked separately.
Store metadata describes maintenance and no longer advertises unavailable application flows.

## 2026-10-15 — Maintenance website handoff

Use the existing in-app browser for the maintenance website action after a handled URL-open
failure on build 135. Preserve retry/error reporting and the gate. Device acceptance is pending.

## 2026-10-27 — PlayaOS workspace import

- Imported current remote main 9f1da34 with filtered history and file provenance, retaining API migration, bound offline edits, maintenance handoff and discovery retirement. The stale local e889fac snapshot was discarded before publication.
- Root pnpm/CI own installation, patching and checks. Native React stays at19.2.3; existing web consumer versions are preserved. Required SDK57 patch updates and explicit Zod3/test-renderer adaptations are recorded in provenance.
- Release and native smoke workflows are manual; current EAS identity, maintenance flags and runtime policy are unchanged. No backend activation, production release or device acceptance is claimed.
- [Workspace decision](../decisions/016-workspace-import.md) links the root ADR and preservation intent.

## 2026-10-27 — Import review hardening

- Await push-token removal before provider sign-out clears the authenticated user; regression tests reproduce the prior ordering failure.
- Align Detox launch smoke and Maestro member sign-out with the current welcome screen and Camp Settings navigation.
- Prepare native Detox caches and simulator utilities explicitly in the manual iOS workflow. Remove a CodeQL-reported unused Python import; preserve original source hashes and label every review adaptation.
- Security review removes metadata authorization, adds role-resolution revision guards, hardens existing Google sign-in to PKCE/S256 with a real SDK/storage regression, minimizes outbound diagnostics and disables Android backup. The import index is 016, preserving original decision 010.

## 2026-10-28 — Second import security review

- Handle resolved provider logout errors, verify SDK credential removal before completing logout, and surface retry from Settings. A real SDK/storage test covers HTTP503 and restart.
- Sanitize document HTML, disable scripts/DOM storage/file access, enforce CSP and block embedded/local/custom-scheme navigation. Preserve static formatting and external browser links.
- Remove private reviewer metadata and secret copies from filtered history; replace the feature ancestry and archive tag against the unchanged PlayaOS base. The initial secret-scan claim missed this plaintext password. Revoke exposed account access independently; preserve the legacy production write freeze.
- Exact-secret scanning also found the same value in the existing web reviewer seeder. Replace its hardcoded password with required private environment input and remove password logging. Protected main ancestry is retained; banning/revocation addresses copies in pre-existing history.

## 2026-10-28 — Push lifecycle and account-deletion review

- Invalidate delayed token acquisition at logout and serialize final cleanup after any in-flight registration write. Session refresh cannot restart registration for the departing identity; new sign-in cycles can register normally. Remove token logging.
- Replace unsupported DELETE to a public page with an explicit member-website deletion handoff. Member/applicant confirmations explain the website step and preserve native session state until genuine deletion is known.

- Follow-through: applicant Status catches logout verification failures and offers retry, matching member Settings. Screen regressions cover the rejected callback and the explicit deletion-handoff dialog without a false sign-out.

- Web inbox review4401900604: extract/re-export shared category routes from both platform modules. Web regressions prevent native SDK initialization while preserving inbox destinations and the async badge-clear contract.

- Detox review4402169585: replace concurrent Promise.any waits with sequential welcome/member checks. The actual smoke callback regression fails against the old implementation and passes all three scheduling/outcome cases after the fix; native device execution remains manual.

## 2026-10-28 — Body-only offline replay assessment

- Confirmed that old subject-scoped jobs could replay under a different account after module restart. Persist and validate initiating user/API/auth-project context for new bike/shift/shelter actions, capturing it before connectivity waits. Preserve unowned/mismatched historical bytes for recovery.
- Pin API credentials across dispatch/401 refresh and check replay generation after credential waits; never retry the old action with a replacement account token or sign that account out. Keep versioned profile/packing contracts and legacy-only replay compatibility guards.
- Real queue/API integration regressions cover cold restart, changed hosts/projects, connectivity/preflight/refresh races, cancelled generations, genuine SDK failures, and successful same-owner replay. Controlled context errors are warnings rather than Sentry faults.

## Member route authorization — 2026-10-28

AuthGate redirects applicant member deep links; the member layout requires a restored session and verified member/admin role before onboarding hooks run. Role changes remove the member subtree immediately. Member onboarding loading/error states no longer mount the member stack. The canonical website member API also checks the verified role before camp reads/writes; application/account endpoints explicitly retain applicant access. Regression tests exercise both actual layouts and a bearer-authenticated shelter join. Legacy backend activation and production freeze remain unchanged.

## 2026-11-10 — Event scope on member routes (playa-0i3qp.11.43)

- Once an org has more than one published event in the camp year, `/api/member/{directory,shifts,dues,shelter}` answer 409 `EVENT_REQUIRED` with `details.candidates`. The app sent no `eventId`, so those screens failed.
- `runEventScoped` passes the candidates to `EventPickerDialog`, which is mounted in the member layout. The member's pick is held in `useEventScopeStore` and added as `?eventId=` on reads and writes alike. Scoped read query keys include the event sent (null when the server picks), so a pick change selects different cache entries, and rows cached or persisted for one event never show under another. With no pick, paths are unchanged, so single-event camps behave as before.
- The pick belongs to the account that made it. Sign-out clears it, and a different account starts unscoped. `ApiError` now carries the body's `details`, and they are validated before use.
- Queued `shift-signup-v1` / `shift-cancel-v1` writes store the event picked when the member acted, and replay with that event. Older entries replay with no event. Real-queue regressions cover both cases.
- The pick is kept between launches in the app's sync storage, keyed by account and API host (the camp). A stored pick is used only while the server still offers it: a 409 whose candidates leave it out drops it and opens the picker. A 404 "Event not found" for the sent id drops it too. No scoped call is retried; the dropped pick re-keys the reads, which fetch again. Sign-out deletes it.

## 2026-11-10 — Packing and profile edits keep their event (playa-0i3qp.11.4.7)

- `fetchPacking(eventId)` and `fetchProfile(eventId)` run through `runEventScoped` in pinned mode and send `?eventId=`. `queryKeys.packingApi` / `profileApi` take the event as a last key part; without it the key is the invalidation prefix for every event.
- `packing-api-v1` and `profile-api-v1` writes capture the event (`writeContext.eventId`, `profileEventId`). Replay preflights against that event, not the current pick, and keeps the entry when the server answers for another event. A profile write may have no year when it has an event.
- Legacy `packing-status` / `profile-update` replay uses only a captured year. Without one, the entry is kept with the `noYear` notice.
- `flushQueue` stores a per-entry `notice` from `replayNotice` (`lib/offline/replay-notice.ts`) and clears it when a later attempt fails for a transient reason. Only the `REPLAY_NOTICE` copy is stored; account or backend mismatches leave the stored bytes unchanged. The dialog shows the notice, the affected item or fields (`lib/offline/pending-entry.ts`), and a line under the first held entry that later edits wait behind it.
- Regressions: `event-pinned-replay.test.ts` (pinned id after the pick changed, mismatched event kept, 409/403 notices, transient clear, legacy no-year), `replay-notice.test.ts`, and the dialog tests.
- Review round (#2448):
  - An event-scoped profile save sends `yearsAttended` in its own annual PATCH, with no year or event. The PlayaOS writer refuses attendance history alongside `eventId` (400), and a queued entry held on that 400 blocked every later edit.
  - `fetchProfile` refuses a response whose `profileEventId` differs from the requested event, as `fetchPacking` does. An older host's annual answer is no longer cached under an event.
  - `useUpdateProfile` and `useUpdatePackingStatus` use `networkMode: 'always'`. They queue themselves offline, so React Query must not pause them until reconnect, when a different event may be picked.
  - The four packing mutations capture the cache key and the list once, in `mutate`/`mutateAsync`. The optimistic row and the request then share one event.
  - `EVENT_SCOPED_KEY_LAYOUTS` includes the packing and profile keys, so dropping a pick resets their null-event caches.
  - An account, host or backend refusal (`OfflineReplayContextError`, now also thrown by the packing and profile preflights) keeps an entry's existing notice. Any other failure still clears it.
- Review round 2 (#2448):
  - Onboarding reads and writes the annual profile. `useOnboardingStatus` uses `useAnnualProfile` (unscoped), and `useUpdateCampYear` and `ProfileCompletionGate` save with `useUpdateProfile({ scope: 'annual' })`. Previously, picking an event the member had no participation in read a null year and attendance, which held a non-admin at an `AttendanceGate` whose buttons were all disabled.
  - Profile PATCHes pass `expectedAuthUserId` and `isCurrent` to the API client. A queue cleared while the event save is in flight never starts the attendance-history request.
  - `fetchPacking` treats a missing write context as no event. An older host's annual list is refused for a requested event and still accepted unscoped.

