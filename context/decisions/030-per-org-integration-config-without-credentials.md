# Decision: A per-camp integration with no secret is an `org_integrations` row

## Context

PLA-1180 ports waffles-admin's DustJunkie bike rentals onto PlayaOS. DustJunkie is an outside
rental company reached through unauthenticated, reverse-engineered public endpoints. It owns
inventory, prices, reservations and payment. Waffles stored the camp's DustJunkie identity in env
vars with Waffles values as defaults, so any deployment without the env filed bookings under
Waffles. PlayaOS needed a per-camp on switch and a home for four public identifiers. It had no
precedent: every existing `org_integrations` row held a secret, and every reader was an email
provider.

## Decision

- **The row.** The flag is one `org_integrations` row per camp:
  - `provider 'dustjunkie'`, `category 'bike_rentals'` (mandatory), `scope 'org'`;
  - `is_active` as the switch, which defaults to off;
  - `metadata {appId, campId, campName, sourcePage}`;
  - `credentials {}` and no Vault.
- **The category is never an email one.** `getEmailProvider` picks the first active `transactional`
  row without filtering on provider, and `transactional` is the column default. A defaulted
  DustJunkie row would silently move the camp's mail onto the SES fallback.
- **Access and config lookup.**
  - The row is read and written through `dbAdmin` only (RLS enabled, zero policies).
  - Config comes from the API key's org alone. No default identity exists, so a missing row is 403.
  - An active row whose metadata fails the schema is an explicit error, not "not enabled".
  - `saveDustjunkieConfig` is an operator helper (select, then update or insert, in a transaction),
    with no route and no UI.
- **Surface.** A separate `/api/v1/bike-rentals` namespace: catalog, waiver, requests,
  reservations, interested-not-reserved. It is separate from the in-house `/bikes` because
  the two model different things. DustJunkie has vendor string ids, free-form statuses and nothing
  persisted; the in-house fleet has uuid rows under a status CHECK. A route collision is not the
  reason.
- **Scoping (per ADR-086).**
  - A request is self-only, and any camp profile may submit, applicants included.
  - Reservations use `scopeToMember`: `admin` and `super_admin` may see the camp, everyone else
    sees their own rows. The `operations` sub-role gets nothing extra.
  - Member filtering happens in portal-data, so other renters never reach the router.
- **Pass-through.** Requests and waiver consent are not persisted; DustJunkie is the record.
  Blank profile names are backfilled best-effort and never block a request.
- **Errors.**
  - Not enabled: 403.
  - Unknown model: 400.
  - Sold out: 409. Waffles returned 400, and this change is intentional.
  - Every vendor failure (network, timeout, non-2xx, non-JSON, schema mismatch): 502, with an
    explicit Sentry capture carrying `{ orgId, path }` and no input. The error handler skips Sentry
    for any `ApiError`.
  - Database failures stay 500.
- **Year.** `getActiveCampYear`, which falls back to the calendar year when no camp year is active.
- **Waiver.** Text, checkboxes and version are vendor constants rotated together in one commit.
  The version's env override is vendor-wide, not camp identity.

**Rejected:**
- `camp_settings` keys: four rows with no switch.
- The `BikeRentals` feature flag: it is default-allow when absent, so it fails open, and it cannot
  hold config.
- A hardcoded org id.
- Env config: deployment-wide, with Waffles defaults.

See [ADR-088](../../docs/decisions/088-per-org-integration-config-without-credentials.md).

## Outcomes

- **2026-09-13 (PLA-1180):** decision recorded with the port. PLA-1187 (SheetDB) can reuse the row
  convention. It carries a secret, so it adds Vault on the same row per ADR-053. Seeding the Waffles
  row waits on the Phase 3 tenant migration.
- **2026-09-13 (PLA-1181):** Camp List removed from the follow-ons. It holds no credential and needs
  no row: the app is decommissioned, and waffles-admin's Camp List code only inserts a listing.
- **2026-09-16 (PLA-1205):** §7's no-persistence stance is superseded in part by
  [decision 033](033-persist-bike-rental-waiver-consent.md) — a consent-audit row is now stored
  after a successful vendor call. Phone and billing-address pass-through is unchanged.
- **2026-09-17 (PLA-1187):** SheetDB is the first secret-bearing instance of the row shape. The
  SheetDB API ID lives in Vault and `credentials_vault_id` points at it; `provider 'sheetdb'`,
  `category 'google_sheets'`, `scope 'org'`, `metadata {}`, `credentials {}` (ADR-053). Read and
  write stay `dbAdmin`-only. The not-enabled error still sits outside the vendor error class.
  Seeding the Waffles row still waits on the Phase 3 tenant migration (PLA-1170); the module is
  tested at the client and DB boundaries with the Waffles row absent. See
  [pattern: Org Integration Tenant Flag](../knowledge/patterns/org-integration-tenant-flag.md).

## Related

- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Feature: Reporting and Audit](../intent/feature-reporting-and-audit.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [Feature: Multi-Tenancy and Org Context](../intent/feature-multi-tenancy.md)
- [Decision: Multi-Tenancy Model](003-multi-tenancy-model.md)
- [Decision: API Paradigm](010-api-paradigm.md)
- [Pattern: Org Integration Tenant Flag](../knowledge/patterns/org-integration-tenant-flag.md)
- [Pattern: Domain Logic in portal-data](../knowledge/patterns/domain-logic-in-portal-data.md)
- [Decision: Persist a bike-rental consent-audit trail](033-persist-bike-rental-waiver-consent.md): supersedes §7's no-persistence stance for consent metadata only
- [ADR-088](../../docs/decisions/088-per-org-integration-config-without-credentials.md)

## Status
- **Created**: 2026-09-13 (Phase: Build)
- **Status**: Accepted
