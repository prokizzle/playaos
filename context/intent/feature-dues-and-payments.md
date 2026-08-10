# Feature: Dues and Payments

## What

Members see what they owe the camp and pay it. Camps configure dues amounts, tiers, discounts,
and additional fees, and can grant scholarships or reduced rates.

Administrators track who has paid, who has not, and what the camp has collected, alongside budget
and bookkeeping records.

## Why

Dues fund the camp — infrastructure, food, fuel, art. Collecting them is the least popular job in
any camp and is traditionally done by one person chasing individuals for months.

Camps also need to avoid excluding people who cannot pay full price, which means the system has to
support quiet, dignified variation in what different members owe.

## Acceptance Criteria

- [x] Members can see what they owe and what they have paid
- [x] Members can pay through the portal (explicit tier selection required before the Givebutter widget)
- [x] Camps can configure dues amounts, tiers, discounts, and fees
- [x] Camps can grant scholarships or reduced rates to individuals
- [x] Administrators can see collection status across the roster (tabbed dues page, attendance segments, type detail modal)
- [x] Payment records are retained for reconciliation

## Related

- [Project Intent](project-intent.md)
- [Decision: Payments and Dues Approach](../decisions/006-payments-and-dues.md)
- [Feature: Membership Lifecycle](feature-membership-lifecycle.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active (already implemented)
