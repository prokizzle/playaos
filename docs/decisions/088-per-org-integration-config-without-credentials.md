# ADR-088: Per-camp integration config with no secret is an `org_integrations` row

**Status**: Accepted
**Date**: 2026-09-13
**Context**: PLA-1180, porting waffles-admin's DustJunkie bike rentals onto PlayaOS under [ADR-085](085-waffles-consumes-the-public-api.md). DustJunkie is an outside bike-rental company. waffles-admin reaches it through endpoints reverse-engineered from DustJunkie's public site, with **no authentication**: the app id and camp id are public, not secrets. DustJunkie owns the bike inventory, the prices, the reservations and the payment, which is collected offline after it reviews a request. Waffles kept the camp's identity at DustJunkie (app id, camp id, camp name) in env vars with **Waffles values as `??` defaults**. So any deployment without the env booked under Waffles, and a blank value slipped past `??`. PlayaOS needs a per-camp on switch plus a place for four identifiers. Nothing sets a precedent for either: every existing `org_integrations` row carries a secret ([ADR-053](053-encrypt-integration-credentials-at-rest-vault.md) Vault), and every existing reader is an email provider.

## Decision

### 1. The tenant flag is one `org_integrations` row

| Column | Value |
|---|---|
| `org_id` | the camp |
| `scope` | `'org'` |
| `provider` | `'dustjunkie'` |
| `category` | `'bike_rentals'` — **mandatory, never defaulted** (see §2) |
| `is_active` | `true` enables the integration for that camp; the column defaults to `false` |
| `metadata` | `{ appId, campId, campName, sourcePage }`, each a trimmed non-empty string |
| `credentials` | `{}` |
| `credentials_vault_id` | `NULL` (the operator helper clears a stale pointer and deletes its secret) |

The unique index `(COALESCE(org_id, …), provider)` allows one row per camp per provider. The existing CHECK requires `metadata` to be a JSON object. `category` and `provider` carry no CHECK, so **no migration** is needed.

`getDustjunkieConfig(orgId)` in `@playa-os/portal-data/dustjunkie/config` reads the active row matching `provider = 'dustjunkie'`, `category = 'bike_rentals'` and `scope = 'org'`, and returns `null` when there is none. The database enforces neither `category` nor `scope`, so the read filters on both: a hand-written row left on the default `transactional` category does not enable the integration. `requireDustjunkieConfig(orgId)` turns that `null` into `DustjunkieNotEnabledError`. When a row is active but its metadata fails the schema, the helper **throws** rather than returning `null`. That is an operator misconfiguration, and reporting it as "not enabled" would hide it. The error names the invalid fields but never their values.

The org id comes only from the validated API key. **No default identity exists**, so a camp without a row can never fall through to Waffles.

### 2. The category must not be an email category

`getEmailProvider` (`packages/portal-data/src/email/providers/resolve.ts`) selects the **first active `category = 'transactional'` row for the org without filtering on `provider`**, and `'transactional'` is the column default. Suppose a DustJunkie row were written with the default category:

1. It could shadow the camp's real email provider.
2. Its empty credentials would then fall through to the SES fallback.
3. The camp's mail would change provider without any error.

The campaigns resolver keys on `category = 'campaigns'`, and the portal email-settings page reads and deletes rows by category. `bike_rentals` avoids all three. `scope = 'org'` keeps the platform resolver (`scope = 'platform'`) from ever matching the row.

### 3. No Vault when there is no secret

DustJunkie has no credential, so nothing goes to Vault and no new env var is added. `saveIntegrationCredentialsToVault` is **not** used because it always creates a Vault secret. Instead, the operator helper `saveDustjunkieConfig(orgId, config)` runs select-then-update-or-insert inside a `dbAdmin` transaction, copying `packages/db/src/vault.ts`. The unique index is an expression index, so it has no plain conflict target for `onConflictDoUpdate`. The helper writes `scope 'org'`, `category 'bike_rentals'`, `credentials {}`, `credentials_vault_id NULL` and `isActive true`. When it updates an existing row that still points at a Vault secret, it clears the pointer and deletes that secret in the same transaction, so an active row never carries a stale credential. It is **not exposed on any route**, and there is no platform or admin UI. Enabling a camp is an operator action.

### 4. `dbAdmin` only

`org_integrations` has RLS enabled with **zero policies** in `supabase/rls-snapshot.json`, so `anon`, `authenticated` and `rls_client` are all denied. The row is read and written only through `dbAdmin`, from the API adapter running under the org key. That is the same path `getEmailProvider` already uses. No `dbRls` read of this table exists or is added.

### 5. A separate `/api/v1/bike-rentals` namespace

| # | Route | Credential | Scope | Response | Errors |
|---|---|---|---|---|---|
| 1 | `GET /bike-rentals/catalog?delivery=` | org key | `members:read` | 200 `{ items }`. Each item: `model`, `bikeType`, `framePreference`, `price`, `deposit`, `transportFee`, `estimatedTotal`, `totalCount`, `ready`. `delivery` is `individual_pickup` or `camp_delivery` (default `camp_delivery`) | 400 invalid delivery; 403 not enabled; 502 vendor |
| 2 | `GET /bike-rentals/waiver` | org key | `members:read` | 200 `{ version, text, checkboxes }` | 403 not enabled |
| 3 | `POST /bike-rentals/requests` | org key + member token | `members:write` | 201 `{ requestId, status }` | 400 validation, unknown model or no email on file; 401 org key alone; 403 not enabled; 404 member not in camp; 409 sold out; 502 vendor |
| 4 | `GET /bike-rentals/reservations?memberId=` | org key + member token | `members:read` | 200 `{ items }`, newest first | 400 malformed memberId; 401 org key alone; 403 not enabled or naming another member as non-admin; 404 target not in camp; 409 another camp profile shares the email; 502 vendor |
| 5 | `GET /bike-rentals/interested-not-reserved` | org key | `members:read` | 200 `{ year, items }` | 403 not enabled; 502 vendor; 500 database |

The scopes reuse `members:read` and `members:write`. `API_KEY_SCOPES` has no bike scope, and the in-house bike, packing, shelter and referral routes already reuse the same pair. Vendor lists come back as `{ items }` with no cursor, unlike [ADR-041](041-v1-cursor-pagination-envelope.md). DustJunkie does not paginate, so no cursor could be honest.

**Why not add these routes to the in-house `/bikes` router?** The two resources model different things.
- **In-house `/bikes`:** PlayaOS-owned fleet rows with uuid ids, a status constrained by a database CHECK, and rentals and assignments persisted locally.
- **DustJunkie:** vendor **string ids** and a **free-form status** (`"ready to ride"` is a string compare). Availability is counted per `bike_type` within an inventory pool, and nothing is stored.

Folding them together would give one resource two id types, two status vocabularies and two gating rules, since the in-house routes are ungated and these are tenant-flagged. The reason is **not** a route collision. Hono matches in registration order, so a literal `/bikes/catalog` registered before `/bikes/{id}` would work. The namespace exists to keep the two models apart.

Route 3's OpenAPI body is declared locally in the router with `@hono/zod-openapi`'s `z` as `.openapi("BikeRentalRequest")`, mirroring the fields. `@hono/zod-openapi` enforces that copy before the handler runs. So the route's validation hook re-parses the body with portal-data's `myBikeReservationSchema` and returns *its* per-field messages (Waffles' wording), not Zod's defaults. The service then validates again with the same schema, which also applies the 10-digit phone rule the OpenAPI copy does not express.

`@playaos/api-client` gains a `bikeRentals` namespace (`catalog`, `waiver`, `requestReservation`, `reservations`, `interestedNotReserved`) as a minor, additive release. Routes 3 and 4 go through `client.withMember(token)`.

### 6. Scoping follows ADR-086

- **Route 3 is self only.** The profile is `requireMember(c).profileId` and the body has no `memberId`, because nobody can accept a waiver or give billing details on someone else's behalf. **Every role `requireMember` admits may submit, applicants included** (`applicant`, `member`, `admin`, `super_admin`).
- **Route 4 uses `scopeToMember(c, memberId)`**, the same rule as `GET /dues` in the [ADR-086](086-api-member-token-alongside-org-key.md) Outcomes:
  - An `admin` or `super_admin` who omits `memberId` gets the whole camp.
  - An `admin` or `super_admin` who names a member gets that member.
  - Anyone else always gets their own rows, and naming someone else is 403.
  - The **`operations` admin sub-role gets nothing extra.** Role alone decides, via `isAdminMember`.
- **Member filtering runs inside portal-data.** DustJunkie's `Renter` query returns every renter for the camp, with name, email, payment and waiver status. The email filter runs before the function returns, so other renters' rows never reach the router.
  - **Match email for the acting member:** their profile email, falling back to the member token's auth email when the profile has none. `profiles.email` is nullable per [ADR-060](060-nullable-profile-email-for-account-less-members.md).
  - **Match email when an admin names someone:** only that person's profile email. The token's email belongs to the admin, so it is never a fallback here.
  - **Refuse a shared email.** Profile emails are neither unique nor required, and email is the only link to a renter. If another profile in the camp carries the resolved address, the member-scoped list answers **409** before calling DustJunkie, instead of returning another person's payment, waiver and rental status.
- **Routes 1, 2 and 5 are org-level.** Routes 1 and 2 serve camp-wide, vendor-public data. Route 5 is an admin surface, which ADR-086 keeps on the org key so machine paths still work.

### 7. Pass-through: nothing is persisted

> **Superseded in part by [ADR-091](091-persist-bike-rental-waiver-consent.md) (PLA-1205).** A `bike_rental_consents` audit row (vendor request id, waiver version + text hash, checkbox map, bike model/type) is now persisted after a successful vendor call, for consent proof and short-window dedupe. **The phone and billing-address pass-through described below is unchanged** — those still never touch a PlayaOS table.

PlayaOS stores **neither the full reservation request nor the member's phone or billing address**, and adds no table for them. A submit goes straight to DustJunkie's `submit-reservation-request` with `waiver_signed`, `waiver_version` and `agreement_checkboxes_confirmed`, and PlayaOS returns the vendor's `requestId` and `status`. DustJunkie is the system of record. As amended by ADR-091 above, a consent-audit row (waiver version, text hash, checkbox map, bike model/type, vendor request id) is now persisted — but the request body itself and the phone/billing-address fields remain pass-through and unstored. Request logs carry no bodies. Error messages and Sentry extras carry no request input.

One small write does happen on submit. If the member's profile `first_name` or `last_name` is blank, it is backfilled from the form. Blank means the empty or whitespace string, because the columns are `NOT NULL DEFAULT ''`. The backfill is best-effort: a failure logs a fixed message with the error class only (a Drizzle error message carries the bound values) and **never blocks the request**. An existing name is never overwritten.

The submit re-reads the live catalog and takes price, `bike_type` and frame preference from it, never from the client. Members always request `camp_delivery`, which is Waffles parity.

### 8. Error mapping

| Condition | Status | Body message |
|---|---|---|
| `DustjunkieNotEnabledError` (deliberately **not** a `DustjunkieError`) | 403 `ForbiddenError` | `DustJunkie bike rentals are not enabled for this camp` |
| Invalid request body | 400 `ValidationError`, with `myBikeReservationSchema`'s per-field messages | `Please fill in the required details` |
| No email on the profile or the member token | 400 `ValidationError` | `Your account has no email address on file.` |
| Acting or named member's profile not in this camp | 404 `NOT_FOUND` | `Member not found` |
| Model not in the catalog | 400 `ValidationError` | `That bike is no longer available to book` |
| Model's `ready <= 0` | **409 `ConflictError`** | `That bike is sold out` |
| Member-scoped reservations when another camp profile shares the resolved email | **409 `ConflictError`** | `Several camp profiles share this email address, so its bike reservations cannot be attributed to one member` |
| Any `DustjunkieError`: network failure, timeout, non-2xx, non-JSON, or a Bike / Renter / reservation body that fails its schema | **502** | vendor unavailable |
| Database failure (interest list, profile read) | 500 | the error handler's unknown-error path |

- **Every vendor failure is typed at the client.**
  - A fetch rejection becomes `DustjunkieNetworkError`.
  - An abort becomes `DustjunkieTimeoutError` (10 s for reads, 12 s for the submit, no retry, `cache: "no-store"`).
  - A non-2xx response becomes `DustjunkieHttpError`.
  - A non-JSON body or a schema mismatch becomes `DustjunkieResponseError`. The vendor parses use `safeParse`, so a raw `ZodError` never reaches the 500 path.
- **The messages keep waffles-admin's wording**, so ported regex assertions still pass: `DustJunkie API returned ${status}` and `…non-JSON response` for reads, and `DustJunkie function ${name} returned ${status}` and `…returned a non-JSON response` for the submit. None of them contains input or PII.
- **Sentry is captured explicitly.** `services/api`'s error handler returns any `ApiError` *before* its `captureException` call, so a thrown 502 `ApiError` would never reach Sentry. A single helper in the bike-rentals router maps `DustjunkieError` in one step: `captureException(err, { orgId, path })` with no request input, then `throw new ApiError(…, 502)`. Route handlers do not repeat that logic. This is new for a route handler: `routes/status.ts` is the only other capture, and it is reserved for unknown failures. It is justified here because a vendor outage is exactly the event that has to alert.
- **Sold out changes from 400 to 409.** Waffles threw `ValidationError("That bike is sold out", { model: "Sold out" })`, a 400. PlayaOS answers 409 because the request was valid and the resource ran out, which is the `ConflictError` capacity meaning. The Waffles swap (PLA-1189) must handle 409. An unknown model stays 400.

### 9. Year: the active camp year, falling back to the calendar year

Route 5 uses `getActiveCampYear(orgId)`, the camp's active `camp_years` row. When no camp year is active, that function **falls back to the current calendar year from the server clock**. The fallback is documented in the service code. The result differs from Waffles, which always used the calendar year, whenever a camp's active year is not the current calendar year. The interest list keeps Waffles' attendance rule: members whose `attendance_response` is `'not_attending'` are excluded, and `NULL` (no answer yet) stays in. `orgId` scopes both the `profiles` join and the `WHERE`.

### 10. The waiver text and version move in lockstep

The waiver comes from `GET /bike-rentals/waiver`: the rental agreement and liability waiver text plus three checkboxes, mirrored verbatim from DustJunkie's booking app, and a version (`"2026-v1"`). It is **not** read from `waiver_templates`. These are vendor constants, not camp content. The optional `DUSTJUNKIE_WAIVER_VERSION` env override (Vercel project `playa-os-api`) is vendor-wide, not per-camp identity, so it does not break the per-org config rule. Setting it without also changing the text records consent to a version whose text the member never saw. **Rotate by code change**, with text, checkboxes and version in one commit. The env override is only for tracking a vendor rotation before that commit ships. waffles-admin must render this payload and must not keep its own copy of the legal text.

## Rationale (or "Why X over Y")

**The table already does what a tenant flag needs.** `org_integrations` is per-org and one row per provider, off by default, carries an object-typed `metadata` column, and is locked to `dbAdmin` by RLS. Every existing reader already treats `is_active` as the switch. Using it adds a row, not a schema.

**A flag that fails open is the wrong flag for a vendor that files bookings under a camp name.** `camp_name` is how DustJunkie assigns a request to a camp, so a camp that is accidentally switched on, or configured with another camp's identity, misfiles real bookings. The feature system's absent-key-means-enabled rule is right for PlayaOS surfaces and wrong here. This integration has to be off until an operator writes a row.

**Vault protects secrets, and there is none.** ADR-053 encrypts credentials at rest. Four public identifiers in a Vault secret would add a Vault dependency and a decrypt on every request, with nothing gained.

**Pass-through is exact parity, and it avoids storing PII.** A local table would give an audit trail and duplicate protection, but it would also store phone numbers and billing addresses in PlayaOS for a booking PlayaOS does not own. Persisting is still possible later as its own decision (see Consequences).

### Rejected

- **`camp_settings` keys.** Workable, but one integration would be spread over four key/value rows with no `is_active` switch and no provider identity. Deciding "enabled" would mean inferring it from which keys happen to exist.
- **`organizations.features.BikeRentals` / the CASL `BikeRentals` subject.**
  - **Fails open:** `isFeatureEnabled` returns `true` when the key is absent, so every camp would be enabled by default.
  - **Wrong feature:** the name already belongs to the in-house bike feature, which the CASL role presets reference.
  - **No config:** a boolean cannot hold the four identifiers, so a second store would still be needed.
- **A hardcoded Waffles org id.** It contradicts per-org identity, makes a second camp a code change, and breaks for staging and test orgs, whose ids differ.
- **Env config (Waffles' `DUSTJUNKIE_APP_ID` / `_CAMP_ID` / `_CAMP_NAME`).** It is deployment-wide rather than per camp, and its Waffles defaults are the fall-through-to-another-camp bug this decision removes. Camp identity lives in the database, never in env.
- **A new table for requests and consent.** Declined for PLA-1180 (pass-through, §7). *Partially reversed 2026-09-15 (PLA-1205):* a consent-audit table now exists, with its own migration, RLS policies, snapshot regeneration and ADR — see [ADR-091](091-persist-bike-rental-waiver-consent.md). It stores consent metadata only, not the full request.

## Consequences

### Good

- **Enabling a camp is data, not code.** Once a camp has its DustJunkie identifiers, any camp can be switched on with one `saveDustjunkieConfig` call.
- **Fails closed.** Without a row: 403. With an invalid row: an explicit error. With no default identity, nothing falls through to Waffles.
- **Camp email cannot be displaced**, as long as the category rule holds.
- **A vendor outage is visible**, as a 502 plus a Sentry event, not an empty list that reads as "nobody booked".
- **The convention is reusable.** **PLA-1187 (SheetDB)** can use the same row shape: one row per provider, a non-email `category`, `is_active` as the flag, and identity in `metadata`. Because SheetDB carries a secret, it adds Vault on the same row through `credentials_vault_id`, per ADR-053. The category rule and the `dbAdmin`-only read apply to it unchanged. *Corrected 2026-09-13 (PLA-1181):* this line first named Camp List as a second Vault-backed follow-on. Camp List holds no credential and needs no row. The app was decommissioned on 2026-06-29, and waffles-admin's `src/lib/camp-list` only inserts a listing.
- **waffles-admin can delete its vendor-facing DustJunkie modules after the swap (PLA-1189):** `client.ts`, `pricing.ts`, `reservation.ts`, `reservations.ts` and `waiver.ts`. Catalog pricing (deposit, transport fee, estimated total), frame preference, the waiver and the matching logic are all served. **Its presentation helpers stay:** `bikeImageSrc` (`bike-image.ts`), `titleCase` (`format.ts`) and the `/public/bikes` assets, because no route returns an image or a display label. The PlayaOS `bike-image` port has no PlayaOS consumer; it is kept, with its tests, for test parity only.

### Bad / Risks

- **No record of consent or requests in PlayaOS.** Consent exists only at DustJunkie. Duplicate submits are possible, since there is no idempotency key (parity with Waffles). Members also cannot see pending requests.
- **The member-to-renter link is email only.** A member who booked under a different email sees no reservations and shows up as "interested, not reserved". Members who share an email with another camp profile get 409 on their reservation list until the duplicate is resolved; a stable member-to-renter mapping is PLA-1205's territory.
- **Vendor latency sits on the request path.** A submit re-reads the catalog (10 s budget) and then POSTs (12 s budget), so it can take about 22 s in the worst case. There is no cache and no retry. The catalog fetch is capped at `limit=1000` with no pagination, so inventory beyond that is silently truncated.
- **Reverse-engineered endpoints.** DustJunkie has already retired one endpoint without notice (`create-checkout`, 403). The next change surfaces as a 502 rate in Sentry, not as a deprecation notice.
- **Contract changes for the Waffles swap.**
  - Sold out is 409, not 400.
  - A vendor failure is a hard 502, where Waffles degraded each page section independently.
  - The interest year comes from the active camp year, not the calendar.
- **Admins are defined by role only.** A Waffles admin with only the `operations` sub-role gets their own reservations from route 4, while route 5 on the org key returns camp-wide data. This was accepted as the ADR-086 rule.
- **Seeding is manual.** Run `saveDustjunkieConfig` for the Waffles org after the Phase 3 tenant migration creates it, and read waffles-admin's live `DUSTJUNKIE_*` Vercel values first, in case they override the code defaults.
- **Category discipline must be kept by hand.** Nothing in the schema stops a future provider row from taking the `transactional` default. The config test asserts `bike_rentals` for DustJunkie only.
- **Not done here:** `GET /bikes/{id}` client drift, MCP tools, portal UI, member cancel (DustJunkie exposes none), the booking-link email (waits on v1 email send, G9), persistence, and the interest-survey semantics of `POST /members/bikes/interest`.

## Related

- [ADR-053: Encrypt integration credentials at rest in Vault](053-encrypt-integration-credentials-at-rest-vault.md): applies only when a secret exists
- [ADR-054: REST is canonical, tRPC frozen](054-api-paradigm-rest-canonical-trpc-frozen.md)
- [ADR-065: Shared vs portal-data package boundaries](065-shared-vs-portal-data-package-boundaries.md): camp-tenant integrations live in portal-data
- [ADR-085: waffles-admin consumes the public API](085-waffles-consumes-the-public-api.md)
- [ADR-086: Member token alongside the org key](086-api-member-token-alongside-org-key.md): scoping rules applied in §6
- [ADR-087: Authenticated writes move to /api/v1](087-authenticated-writes-move-to-api-v1.md)
- [ADR-091: Persist bike-rental waiver consent](091-persist-bike-rental-waiver-consent.md): supersedes §7's no-persistence stance for consent metadata only
- [Context decision 030](../../context/decisions/030-per-org-integration-config-without-credentials.md)
- [Pattern: Org integration tenant flag](../../context/knowledge/patterns/org-integration-tenant-flag.md)
- [Waffles ↔ PlayaOS API coverage](../plans/waffles-api-coverage.md)
