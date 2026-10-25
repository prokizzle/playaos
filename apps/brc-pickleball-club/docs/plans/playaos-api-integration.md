# BRC PlayaOS integration audit

Plan and dependencies: Beads `playa-j7g` (children `.1`–`.6`). This inventory describes the imported implementation, not verified live functionality.

## Rollout audit update (2026-10-25)

The source candidate is merged through PR #2187 (`87ca6d9`). Current production
public pages and signed-out redirects are verified at mobile/desktop widths.
OAuth start has the expected client/callback/PKCE and protected transaction cookie,
but the actual provider rejects the callback: Supabase registrations still contain
only the hosted-portal callback, despite the broader local metadata below.
Reconcile through the supported OAuth admin update without changing client IDs or
secrets. Do not treat the earlier local-registration audit as IdP validation.

Production and preview now have session-secret entries, but the preview still
lacks the camp key, org and OAuth client configuration and an exact registered
callback. The public
Supabase avatar origin is now configured for production/preview and needs a new
build. Controlled member/admin account access and authenticated stage checks remain
pending; provider activation and real application/signature/payment/calendar writes
are excluded. See the [dated parity verification](../../../../docs/plans/shared-camp-portal-parity.md).

## Confirmed prerequisites (2026-10-23)

The initial read-only production audit found the existing `brc-pickleball-club` org, 27 profiles (three active administrators, one approved member, 17 invited members, six pending applicants), public and confidential OAuth registrations with current Supabase mappings. Their local registration metadata lists the production `https://brcpickleballclub.com/auth/callback` URI; this did not verify the authoritative provider registration (see the rollout update above). Local metadata lists port 3000, while this workspace uses 3300; update registration before testing a local callback. No duplicate org/client is needed.

Three non-revoked org keys exist. Two portal keys have member/application/dues/shift read/write, org read and email write scopes; a third integration key also has document read/write. Which key is configured in BRC is not verified. Do not widen unrelated keys. Document reads/signing require documents:read/write; org-setting mutations require members:write. Verify the configured key through authenticated route checks before rollout.

Vercel lists production entries for org/API/client configuration and secrets, but sensitive values are unavailable through export. This proves entries exist, not that their values are nonempty/current or that the client secret matches its current registration. At the initial audit, `PLAYAOS_SESSION_SECRET` and `PLAYAOS_OAUTH_REDIRECT_URI` were not provisioned. Current session-secret entries exist; the production callback uses its apex default. No production settings or data changed during that initial audit.

## Route/credential matrix

| Surface | Imported behavior/gap | Supported target |
|---|---|---|
| Sign-in/callback/refresh | Old IdP login/exchange/refresh + custom issuer/org audience | Current auth-host OAuth facade, server PKCE and protected cookies; API-resolved membership |
| All member/admin guards | Token `sub` treated as profile UUID | `withMember(accessToken)` + `/members/me`; explicit returned profile ID/role/org |
| Member home/profile/payment | Bare org-key reads; legacy self-update | Member-bound v1 profile/dues/payment page; active camp year from org data |
| Member shifts | Legacy embed signup/cancel, subject-ID comparisons | Member-bound v1 signup/cancel and API profile identity; existing waitlist guards |
| Member directory | Admin roster helper joins dues; full private profile lookup | Member-safe directory list/detail contracts, no private campmate profile read |
| Waivers/documents | Legacy embed waiver/status; unscoped application lookup | Published active document requirements, signatures/status/download and API-owned gates; preserve historical records |
| Admin dashboard/roster/applications | Bare key list/get, per-row enrichment, failures become empty arrays | Current member-bound admin contracts and explicit unavailable states |
| Admin transitions/annotations/history/settings/dues/announcements | Older Bearer embed dispatch | Inspect SDK v1 dispatch per method, bind admin member token and enforce action permissions |
| Admin interview/calendar + public booking | Existing SDK adapters and interviewer=token sub | Current scheduling contracts, profile IDs, token-protected public booking; retain unconfigured-provider states |
| Public interest form | Resend x2 + SheetDB + API mirror; fake birthday/consents and free-text answer encoding | Honest configurable answers and durable acceptance; preserve existing pipes until tested parity |
| SheetDB/backfill | Existing email joins and zero-state backfill | Dry-run reconciliation, idempotency and no notification replay before any retirement |
| Packing | Static content and uncontrolled checklist | Preserve for this repair; do not claim persisted packing functionality |

Public machine submissions and token-protected booking use their supported public/embed contracts; do not blindly add a human credential. Human-facing private reads/writes require member identity. Use current route schemas for scopes and actual method dispatch, not historical documentation.

## Remaining release evidence

Current credentials/registration matching, configured key scopes, exact registered local/preview callbacks, session-secret provisioning, staged browser flows for member/admin and production smoke remain release prerequisites (`playa-j7g.6`). Email, payment and Google/calendar provider activation are outside this repair. Authenticated behavior is not certified by a successful build or a public-page smoke test.


## Member implementation update (playa-j7g.3)

Member shell/self-profile, photos/preferences, dashboard/bootstrap, dues/history,
documents/waivers and directory now use the verified request context. Annual
reads require configuredActiveCampYear without clock fallback; safe directory
reads use the published directory projection and no private roster/dues join.
Shared forms retain explicit clears and confirmed-save/read-only-retry semantics.
The old application-ID waiver lookup and embed sign pipeline are removed while
retaining both local URLs, canonical document IDs, signatures and receipts.

The working waitlist-capable shift transport remains unchanged. `/member/onboarding`
uses the shared onboarding journey to make all five API-selected gates actionable:
attendance, account, documents, profile and shelter. Request-bound actions recheck
member identity and the configured camp year; shelter completion uses supported
atomic API operations. Canonical reads determine advancement, without a second
rule tree or optimistic completion.
Historical signed-agreement listing beyond the supported member-page contract
is not fabricated. Administrator implementation is recorded below; the release
prerequisites above remain pending; no production settings, providers, calendars or real signatures changed.

See [member intent](../../context/intent/feature-member-portal.md),
[ADR-121](../../../../docs/decisions/121-brc-current-oauth-and-member-identity.md)
and [ADR-122](../../../../docs/decisions/122-shared-camp-portal-components.md).

Original photo bytes are retained, but existing-photo editing currently recrops
the displayed avatar through the public shared control. A member-self original
retrieval contract and original-source recropping are separately tracked in
`playa-3714n`; the administrator-only download route is not used as a bypass.

## Directory avatar origin

Set `NEXT_PUBLIC_SUPABASE_URL` to the API camp's exact HTTPS Supabase project URL
before building and starting BRC. This public URL contains no database credentials.
The image optimizer and directory projection accept only that hostname's
`/storage/v1/object/public/` objects; unrelated projects and private objects are
rejected. Without valid configuration, remote avatars fall back to initials;
local relative images remain supported. Provisioning and deployed verification
remain release gates under `playa-j7g.6`; this change does not write live settings.

## Administrator implementation candidate (playa-j7g.4)

Dashboard, roster/detail/dues, application triage and annotations, activity,
settings, announcements, shift inspection and existing scheduling/provider
screens use verified administrator-bound public contracts. Enriched projections
replace per-row private reads. Current-year checks also apply to manual booking
tokens, and status/annotation writes share canonical reconciliation locks.

Two read gaps are repaired additively: org configuration returns its canonical
nullable tagline/description columns, and scheduling settings return active,
org-scoped booking-link IDs. Missing older-server fields remain unavailable; no
client invents a booking-link ID or clears branding from missing data. Calendar
status is verified separately from read failure. No provider is activated.

Known partial and ambiguous announcement results display receipts without blind
resends. Legacy SheetDB backfill is visibly unavailable pending the separately
approved reconciliation task, rather than calling anonymous application creation
for established profiles. Public interest submission and public opaque-token
booking keep their existing transports. See [admin intent](../../context/intent/feature-admin-portal.md)
and [application review](../../context/intent/feature-admin-applications.md).
Source validation does not satisfy staged credential, delivery or rollout gates.

Manual payment entry uses the current year-ledger operation and the canonical
eligible-payer projection; it does not create an obligation or a pending row that
never reaches the displayed balance. Rendered actor/year scope is rechecked
before writing. Interactive application and financial snapshots retain receipts
and read-only retries locally instead of triggering an unguarded server-page
refresh during canonical read failure.


## Public application and reconciliation candidate (playa-j7g.5)

Public submissions now use an optional immutable receipt key through the existing
application create contract. Canonical acceptance precedes optional Resend mail
and SheetDB mirroring; matching retries recover the original application and
year without replaying delivery. Unconfirmed saves keep the draft and cannot
claim acceptance. Missing delivery evidence remains unknown and requires review.

Collected answers are retained in typed versioned custom fields. Birthdays,
acknowledgements, availability and other unasked questions are not manufactured.
The API preserves omitted existing profile facts and explicitly unknown consent;
its configured active year governs fresh submissions. Server-only receipt storage
keeps browser application-table privileges intact.

The guarded reconciliation report preserves every source row and flags exact-email
candidates, duplicates, ambiguity, unmatched records and field differences. It
compares the configured year and member identities; source timestamps do not
establish historical camp years. It is not a historical import or full historical
parity certification. SheetDB reads and mirroring remain retained, and the legacy
backfill remains unavailable. No real notifications or historical records are
replayed during validation. Reviewed historical import and retirement need their
own supported provenance-aware contract and acceptance evidence.

See [public application intent](../../context/intent/feature-public-applications.md)
and [ADR-123](../../../../docs/decisions/123-brc-application-receipts-and-reconciliation.md).
