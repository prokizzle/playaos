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
- [x] An administrator can reactivate an expired scholarship, and its discount code applies again only once the scholarship reads as assigned
- [x] Administrators can see collection status across the roster (tabbed dues page, attendance segments, type detail modal)
- [x] Payment records are retained for reconciliation
- [x] A Givebutter-originated payment cannot be recorded as refunded locally unless Givebutter shows that refund
- [x] A Givebutter webhook delivered twice — concurrently or as a replay — records one payment and one set of dues lines (PLA-1186)
- [x] A Gmail payer matches their member whatever dots the address carries, while `+tag` addresses stay distinct; an address matching several people is recorded unattributed and never used to create a member (PLA-1186, WAFW-462)
- [x] A refund that arrives before its payment waits for the payment instead of dead-lettering (PLA-1186)
- [x] Delayed (ACH) Givebutter settlements that never get a webhook are promoted by the hourly reconciliation job; unmatched transactions and false refunds alert once and never invent payment rows (PLA-1212)
- [x] Failed Givebutter webhook deliveries are imported from a stored cursor into `webhook_logs` for replay, and the live receiver writes those logs on every verified delivery (PLA-1213)
- [x] A Givebutter webhook-activity import that hits a temporary database outage aborts the run with one error instead of one Sentry event per activity (PLA-1234)
- [x] A dues line keeps its member attribution: `dues_payments.user_id` is ON DELETE RESTRICT, so removing a profile cannot silently null who the row belongs to; the duplicate-profile merge moves the attribution to the surviving profile first (PLA-1153)

## Related

- [Project Intent](project-intent.md)
- [Decision: Payments and Dues Approach](../decisions/006-payments-and-dues.md)
- [Decision: Givebutter is the ledger of record for refunds](../decisions/023-givebutter-refund-ledger.md)
- [Decision: Protect dues attribution with a RESTRICT foreign key](../decisions/038-dues-attribution-restrict-fk.md)
- [Crowded integration developer guide](../../docs/guides/crowded-integration.md)
- [Feature: Membership Lifecycle](feature-membership-lifecycle.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)
- [Decision: Scheduled Jobs That Need Node Run on services/api](../decisions/031-node-scheduled-jobs-via-api.md) — Givebutter reconciliation and webhook-activity import run on this path (PLA-1212, PLA-1213)
- [Anti-Pattern: Per-row Sentry on a database outage](../knowledge/anti-patterns/per-row-sentry-on-db-outage.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-08-18 (Givebutter refunds must exist at the provider before the portal records them)
- **Updated**: 2026-08-31 (provider-neutral payment language; Crowded guide linked)
- **Updated**: 2026-09-12 (Givebutter webhooks idempotent under concurrent delivery; Gmail-canonical payer matching; refunds defer until their payment lands)
- **Updated**: 2026-09-16 (hourly Givebutter reconciliation settles delayed payments; unmatched alert once — PLA-1212)
- **Updated**: 2026-09-16 (failed Givebutter deliveries imported for replay; live receiver writes webhook_logs — PLA-1213)
- **Updated**: 2026-09-17 (webhook-activity import aborts on transient DB outages — PLA-1234)
- **Updated**: 2026-09-28 (dues attribution protected by RESTRICT FK; merge reassigns it — PLA-1153)
- **Status**: Active (already implemented)
