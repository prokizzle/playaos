# Decision: Persist a bike-rental consent-audit trail (amends decision 030 / ADR-088 §7)

## Context

PLA-1205. [Decision 030](030-per-org-integration-config-without-credentials.md) (ADR-088) §7
decided PlayaOS stores neither the DustJunkie reservation request nor waiver consent — DustJunkie
is the system of record and a submit is pure pass-through. That decision named the consequence
explicitly: no consent record, and no idempotency key, so a retry or double-tap could double-submit.
PLA-1205 asks for both addressed without reopening the PII question §7 also settled (no phone, no
billing address stored).

## Decision

- **A `bike_rental_consents` table, not a copy of the request.** `id`, `orgId`, `profileId`,
  `dustjunkieRequestId` (nullable only if the vendor call fails before returning one),
  `waiverVersion`, `waiverTextHash` (sha256 of the waiver text at submit time), `agreementCheckboxes`
  (jsonb), `bikeModel`/`bikeType`, `createdAt`. No phone, no billing address — those keep passing
  straight through to DustJunkie unstored, unchanged from decision 030.
- **Vendor-first, consent-second.** DustJunkie is called first (no rollback path for a real
  reservation); the consent row is written after, in the same `dbAdmin` transaction as the existing
  profile-name backfill. A failure there is logged and never turns a successful vendor reservation
  into a user-facing error.
- **Idempotency is an app-level short-window (5 min) duplicate check** on `(orgId, profileId,
  bikeModel, bikeType)` via a plain (non-unique) index — not a client-supplied idempotency key, and
  not a unique constraint (a legitimate re-submit after the window must succeed). A match returns
  the earlier request (`duplicate: true`) instead of calling DustJunkie again.
- **RLS is read-only: member reads own rows, admin reads the camp's.** No write policy — the table
  is written only through `dbAdmin`, after a successful vendor call.
- **Response shape stays additive.** `POST /bike-rentals/requests` keeps `{ requestId, status }` and
  adds an optional `duplicate` field; `@playaos/api-client`'s existing typing is extended, not
  broken.

## Related

- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [Decision: A per-camp integration with no secret is an `org_integrations` row](030-per-org-integration-config-without-credentials.md)
- [Pattern: Domain Logic in portal-data](../knowledge/patterns/domain-logic-in-portal-data.md)
- [ADR-091](../../docs/decisions/091-persist-bike-rental-waiver-consent.md)
- [ADR-088](../../docs/decisions/088-per-org-integration-config-without-credentials.md)

## Status
- **Created**: 2026-09-16 (Phase: Build)
- **Status**: Accepted
