# ADR-091: Persist a bike-rental consent-audit trail (amends ADR-088 §7)

**Status**: Accepted
**Date**: 2026-09-15
**Context**: PLA-1205. [ADR-088](088-per-org-integration-config-without-credentials.md) §7 decided that PlayaOS stores neither the DustJunkie reservation request nor waiver consent — DustJunkie is the system of record and a submit is pure pass-through. That decision listed the consequence explicitly: "No record of consent or requests in PlayaOS. Consent exists only at DustJunkie. Duplicate submits are possible, since there is no idempotency key." PLA-1205 asks for both problems addressed: a durable record that a member saw and accepted a specific waiver version, and protection against the same member double-submitting the same bike (a slow network retry, an accidental double-tap). This ADR narrows — but does not reverse — ADR-088 §7.

## Decision

### 1. A consent-audit table, not the request

`bike_rental_consents` (`packages/db/src/schema/bikes.ts`, migration `20260915030000_pla1205_bike_rental_consents.sql`) records that a request was made and what was consented to. It is explicitly **not** a copy of the request:

| Column | Purpose |
|---|---|
| `id` | uuid pk |
| `orgId` | tenant scope |
| `profileId` | the member who submitted, FK `profiles.id` cascade |
| `dustjunkieRequestId` | the vendor's id for the request; `null` only on a short-lived in-flight claim row between the dedupe insert and vendor finalization (see §2) |
| `waiverVersion` | the version string shown at submit time |
| `waiverTextHash` | sha256 of the waiver text at submit time, so a later dispute can verify which text version the member actually saw, without storing the text redundantly per row |
| `agreementCheckboxes` | jsonb copy of the checkbox map the member submitted |
| `bikeModel` / `bikeType` | from the catalog item the submit was for; supports the dedupe lookup (§3) |
| `createdAt` | |

**Deliberately absent: `phone`, billing address fields.** Those keep passing straight through to DustJunkie exactly as ADR-088 §7 already described, unstored. This is the one part of §7 this ADR does **not** touch — PlayaOS still has no reason to hold a member's phone number or billing address for a booking it doesn't own or process payment for. Adding those columns "for completeness" was considered and rejected: it would recreate the exact PII-retention exposure ADR-088 accepted pass-through specifically to avoid.

### 2. Claim, vendor call, finalize — and never block on local writes

The vendor call is still the action with no rollback path: a real reservation exists at DustJunkie the moment it succeeds. To dedupe concurrent submits without holding a Postgres connection open across DustJunkie's ~12s function timeout (#1974 review), `submitMemberBikeRentalRequest` inserts a **short-lived claim row** (`dustjunkieRequestId = null`) inside an advisory-locked transaction, calls DustJunkie after that transaction commits, then **finalizes** the row with the returned vendor id. A successful vendor response **must** include a request id; otherwise PlayaOS treats the call as failed and releases the claim.

After a successful vendor call, consent finalization and the existing profile-name backfill from ADR-088 §7 run as separate best-effort writes (each in its own try/catch). A profile backfill failure must not roll back consent finalization, and neither may turn a successful booking into a user-facing error.

If either local write fails after a successful vendor call, the failure is logged to Sentry and the request still returns success to the member. The vendor reservation is real regardless of whether PlayaOS managed to write its own audit trail.

### 3. Idempotency: an app-level short-window duplicate check, not a client key

No client-supplied idempotency key. Before calling DustJunkie, `submitMemberBikeRentalRequest` looks for an existing `bike_rental_consents` row for `(orgId, profileId, bikeModel, bikeType)` created within the last 5 minutes. If one exists with a finalized vendor id, that id and a `duplicate: true` marker are returned and DustJunkie is not called again. If the row is an in-flight claim (`dustjunkieRequestId` still null), the handler polls briefly for finalization instead of returning `{ duplicate: true, requestId: null }`.

A unique constraint was rejected: a member legitimately re-requesting the same bike model after the window (a cancelled request, a changed mind, a second season) must succeed, and a unique index would permanently block that. The plain (non-unique) index `idx_bike_rental_consents_org_profile_created` on `(orgId, profileId, createdAt)` supports the window lookup without that constraint.

Five minutes is a judgment call sized to cover retry storms (double-tap, client retry-on-timeout) without blocking a genuinely repeated legitimate action for long.

### 4. RLS: read-only, self-or-admin

- **Member**: can read their own rows (`profileId` resolves to their own profile within the org).
- **Admin / super_admin**: can read every row in the camp.
- **No write policy.** The table is written only through `dbAdmin`, from `submitMemberBikeRentalRequest`'s claim/finalize path (including the short-lived in-flight claim row). This matches how ADR-088 already scopes every DustJunkie-adjacent write to `dbAdmin`.

### 5. Response shape stays backward compatible

`POST /bike-rentals/requests` keeps its `{ requestId, status }` response shape. The dedupe path adds an optional `duplicate: true` field rather than changing the existing fields, so `@playaos/api-client`'s existing `bikeRentals.requestReservation` typing is extended, not broken.

## Rationale (or "Why X over Y")

**A consent-audit row is the minimum that satisfies PLA-1205 without re-opening the PII question ADR-088 closed.** The two problems PLA-1205 names — no proof of consent, no dedupe — are both solvable with what version was shown, what was checked, and when, plus a short-window lookup key. Neither needs the phone number or the billing address.

**Vendor-first for the reservation, claim-first for dedupe.** DustJunkie is the system of record for the reservation; there is no API to cancel or roll back a submitted request. The claim row exists only to serialize concurrent submits and must never be mistaken for a completed audit entry: it is finalized with the vendor id after a successful call, deleted on definite client-side rejection, and left in place (with polling on retries) when the vendor outcome is ambiguous (timeout/network).

### Rejected

- **Persist the full request (name, phone, billing address).** This is exactly the exposure ADR-088 §7 chose pass-through to avoid. PLA-1205 does not ask for it, and there is no PlayaOS-side use for it — DustJunkie owns the reservation lifecycle end to end.
- **A unique constraint for idempotency.** Blocks legitimate re-submits after a cooldown. See §3.
- **A client-supplied idempotency key (e.g. `Idempotency-Key` header).** Would require API-client and portal UI changes to generate and persist a key across retries, for a problem the short-window server-side check already solves without any client change.
- **Treating the in-flight claim row as a completed consent record.** Admins may briefly see a row with a null vendor id while a submit is in flight; finalized rows always carry the vendor id returned on success.
- **Failing the whole request if the consent write fails post-vendor-call.** Would convert a successful reservation into a user-facing failure over a problem (the audit trail) that is not load-bearing for the member's booking.

## Consequences

### Good

- Members and admins now have a queryable record that a specific waiver version was shown and accepted, with the exact checkbox state, for later disputes.
- A retried or double-tapped submit within 5 minutes returns the existing vendor request instead of creating a second reservation at DustJunkie.
- The RLS shape (self read / admin read / dbAdmin-only write) matches the established pattern elsewhere in the schema (e.g. `shopping_items`' admin-write policy, `notification_log`'s recipient-scoped read) — no new pattern introduced.
- Phone and billing address exposure is unchanged from ADR-088 — this ADR doesn't reopen that trade-off.

### Bad / Risks

- **Still not a full booking record.** An admin cannot see a member's rental status, payment, or bike assignment from this table — that data lives only at DustJunkie (`listBikeRentalReservations`, unchanged by this ADR).
- **The dedupe window is a heuristic, not a strong guarantee.** A retry more than 5 minutes after the first attempt still reaches DustJunkie a second time — Waffles parity, unchanged from ADR-088.
- **`waiverTextHash` only proves which text a member's client *received*, not which text they read.** It is an audit aid, not legal proof of informed consent.
- **The consent row can be missing even for a real reservation** (best-effort write, §2) — a queryable trail that is occasionally absent must not be read as "no request was made."

## Related

- [ADR-088: Per-camp integration config with no secret is an `org_integrations` row](088-per-org-integration-config-without-credentials.md): §7 is superseded by this ADR for the consent-record part; the phone/billing-address pass-through stance in §7 is unchanged.
- [ADR-054: REST is canonical, tRPC frozen](054-api-paradigm-rest-canonical-trpc-frozen.md)
- [ADR-086: Member token alongside the org key](086-api-member-token-alongside-org-key.md): scoping rules for route 3, unchanged by this ADR
