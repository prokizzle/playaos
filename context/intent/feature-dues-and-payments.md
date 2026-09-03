# Feature: Dues and Payments

## What

Members see what they owe the camp and pay it through the camp's configured payment provider.
Camps configure dues amounts, tiers, discounts, and additional fees, and can grant scholarships
or reduced rates.

Administrators track who has paid, who has not, and what the camp has collected, alongside budget
and bookkeeping records.

## Why

Dues fund the camp — infrastructure, food, fuel, art. Collecting them is the least popular job in
any camp and is traditionally done by one person chasing individuals for months.

Camps also need to avoid excluding people who cannot pay full price, which means the system has to
support quiet, dignified variation in what different members owe.

## Acceptance Criteria

- [x] Members can see what they owe and what they have paid
- [x] Members can pay through the portal using the camp's configured provider
- [x] Camps can configure dues amounts, tiers, discounts, and fees
- [x] Camps can grant scholarships or reduced rates to individuals
- [x] Administrators can see collection status across the roster (tabbed dues page, attendance segments, type detail modal)
- [x] Payment records are retained for reconciliation
- [x] A Givebutter-originated payment cannot be recorded as refunded locally unless Givebutter shows that refund

## Related

- [Project Intent](project-intent.md)
- [Decision: Payments and Dues Approach](../decisions/006-payments-and-dues.md)
- [Decision: Givebutter is the ledger of record for refunds](../decisions/023-givebutter-refund-ledger.md)
- [Crowded integration developer guide](../../docs/guides/crowded-integration.md)
- [Feature: Membership Lifecycle](feature-membership-lifecycle.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-08-18 (Givebutter refunds must exist at the provider before the portal records them)
- **Updated**: 2026-08-31 (provider-neutral payment language; Crowded guide linked)
- **Status**: Active (already implemented)
