# Decision: Runtime authentication and mixed data access

## Context
Runtime sign-in and the auth store still use the legacy Supabase session. Migration code is present but not activated. A member profile identifier must not be inferred to equal a future canonical authentication subject.

## Decision
Use supabase-js for the current Google/Apple/email flows, session restoration, and role resolution. Native credentials use chunked SecureStore; web uses localStorage. AuthGate routes by session/role. lib/api.ts attaches the session Bearer token, retries once after a 401 refresh, and separates a missing-session race from rejected credentials.

Data access is currently mixed: application, payments, documents, shelter and bikes use member API contracts; profile reads and topic/email preferences now use APIs. New profile/annual/history saves use one guarded API PATCH. Available and assigned shift reads now use the member API with a device-local date cutoff. Inbox rows, unread counts and individual/bulk receipts now use the API. Visible camp dates now use the server-year API. Dashboard preparation now uses the validated member API. Packing reads and new writes, dues preparation and tier selection, directory filter metadata and shelter deletion now use authenticated member APIs as documented in decision 015. Original queued entries remain legacy-shaped and use their original helpers only when the host reports the legacy backend. Do not claim all hooks use REST or all hooks use direct queries.

The API notifications preference contract is not the notification inbox. Account deletion calls /delete-account and then signs out; canonical global deletion activation is not complete in this app.

## Rationale
Secure storage and serialized auth operations address observed session persistence/race problems described in source comments. The current split reflects incremental migration. The original reason for every direct-query boundary is not documented.

## Alternatives Considered
A complete canonical native sign-in/API cutover is not implemented yet. Reusing a confidential web OAuth client or putting an organization API key in the native bundle conflicts with the existing public-client foundation. Historical alternatives for the legacy runtime are not documented.

## Shift-read decision

[ADR 0008](../../docs/adr/0008-shift-api-reads.md) moves available/assigned shift reads to the
existing member API, preserving device-local cutoffs and server eligibility. Nullable fields are
normalized; untimed shifts do not create device calendar events. Existing queued shift writes
remain unbound and are not retargeted by this read migration.

## Directory-read decision

[ADR 0009](../../docs/adr/0009-directory-api-reads.md) moves directory lists and details to the safe
member directory contract. Filters run before server pagination; totals drive next-page decisions.
New keys include account/API host and do not reuse legacy directory caches. Backend photo origins
are preserved. Non-admin real names follow the companion abbreviation convention, and private
contacts are omitted. Retained shelter/shift-type filter helpers now use the authenticated directory-options API.

## Inbox decision

[ADR 0010](../../docs/adr/0010-inbox-api-reads-and-receipts.md) uses one account/API-host-scoped
inbox query for rows and count. Selective acknowledgements require the read's verified profile,
backend and write-version context; the companion checks those expectations before dispatch.
The latest-100 screen window is retained. Native badges refresh from actual unread counts; push
receipt/tap and foreground transitions invalidate the shared query. No offline receipt queue or
legacy storage fallback is introduced. Canonical ADR-107 schema/API deployment precedes adoption.

## Camp-date decision

[ADR 0011](../../docs/adr/0011-camp-dates-api.md) moves the active camp information date hook to
the visible member API. The canonical server chooses its active camp year. New account/host keys
exclude legacy device-year caches. Dashboard preparation now uses the API aggregate described in decision 013. Home greeting, Crew nearby city,
and Camp profile identity now use the existing API profile query; those identity-only surfaces no
longer read the dashboard aggregate.

## Member-shell identity boundary

Home greeting, Camp profile card, and Crew nearby-city filtering use the existing profile API hook,
not the legacy dashboard aggregate. Home retains the aggregate for preparation status and shifts.
This applies the established profile-read API choice; it introduces no new endpoint or readiness rule.
Reuse the profile query's cached/error behavior, and do not fall back to dashboard identity on failure.

## Outcomes
The tested `toProfilePatch` adapter is wired to profile save hooks: it allowlists writable fields, preserves omissions, normalizes nullable clears, and replaces the supplied social form. The shared request executor binds new saves to host/account/profile/backend/year and checks server capability; attendance history is part of the same request. The native auth activation and other API migration gates remain.

The existing runtime remains legacy authenticated. New profile-read/preference adapters are local branch work; deployment/device acceptance is recorded separately in the migration ledger.

## Evidence
- [components/auth-gate.tsx](../../components/auth-gate.tsx)
- [stores/auth-store.ts](../../stores/auth-store.ts)
- [lib/supabase.ts](../../lib/supabase.ts)
- [lib/api.ts](../../lib/api.ts)
- [hooks/use-profile.ts](../../hooks/use-profile.ts)
- [hooks/use-delete-account.ts](../../hooks/use-delete-account.ts)
- [docs/migrations/playaos-mobile.md](../../docs/migrations/playaos-mobile.md)

## Related
- [Decision: Remaining member API boundaries](015-remaining-member-api-boundaries.md)
- [Decision: Dashboard API boundary](013-dashboard-api-boundary.md)
- [Project Intent](../intent/project-intent.md)
- [Feature: Sign-in and account management](../intent/feature-authentication-and-account.md)
- [Feature: Camp applications](../intent/feature-applications.md)
- [Feature: Member profiles and crew directory](../intent/feature-profiles-and-directory.md)
- [Feature: Readiness and member home](../intent/feature-readiness-and-home.md)
- [Feature: Camp information and travel planning](../intent/feature-camp-information.md)
- [Feature: Camp shifts and planning](../intent/feature-shifts-and-calendar.md)
- [Feature: Packing lists](../intent/feature-packing.md)
- [Feature: Shelter coordination](../intent/feature-shelter.md)
- [Feature: Bike rental requests](../intent/feature-bike-rentals.md)
- [Feature: Documents and signatures](../intent/feature-documents.md)
- [Feature: Inbox and communication preferences](../intent/feature-communications.md)

- [Anti-pattern: Legacy origin for API photos](../knowledge/anti-patterns/legacy-origin-for-api-photos.md)

- [Knowledge: Project structure](../knowledge/project-structure.md)

- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)

- [Pattern: Authenticated API request boundary](../knowledge/patterns/authenticated-api.md)

- [Pattern: Chunked and serialized secure storage](../knowledge/patterns/secure-session-storage.md)

- [Pattern: Reuse the same request for immediate and queued work](../knowledge/patterns/shared-request-executors.md)

- [Pattern: Normalize server rows at the data boundary](../knowledge/patterns/row-mapping.md)

- [Pattern: Classify expected errors and report actionable faults](../knowledge/patterns/error-reporting.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Accepted
- **Note:** Documented from current code/configuration; inferred rationale is labeled. Documentation date is not the original choice date.

## Client security review outcome — 2026-10-27

[Client security boundaries](017-client-security-boundaries.md) records trusted role resolution, legacy S256 sign-in, diagnostic data minimization and Android backup exclusion. Existing account/data services and canonical native activation gates remain separate.

## Member route authorization — 2026-10-28

AuthGate redirects applicant member deep links; the member layout requires a restored session and verified member/admin role before onboarding hooks run. Role changes remove the member subtree immediately. Member onboarding loading/error states no longer mount the member stack. The canonical website member API also checks the verified role before camp reads/writes; application/account endpoints explicitly retain applicant access. Regression tests exercise both actual layouts and a bearer-authenticated shelter join. Legacy backend activation and production freeze remain unchanged.
