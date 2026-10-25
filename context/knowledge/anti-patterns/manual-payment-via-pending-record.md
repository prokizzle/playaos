# Anti-pattern: Manual payment through a pending-record adapter

## Problem

A supported SDK method can still represent a different operation from the UI.
The compatibility admin.dues.create method inserts a pending payments row. It
neither creates a fee assignment nor credits the year-specific dues ledger.
The dues status read calculates obligations and paid amounts from those canonical
sources, so a fixture that invents a new dues row after that call hides a broken
workflow. The status view already has a row for each profile in the active year;
filtering to members with no status row does not identify eligible payers.

## Use instead

For recording a manual payment, use payments.adminOperation with the
manual_payment action, verified payer, amount, method and configured year. Select
payers through the current payments.adminPage projection. Compare the rendered
actor/year scope before writing, then reconcile the existing status row from the
canonical read. Recording payment is distinct from assigning a fee obligation.
Do not repair ledger totals by patching a raw payment amount or status; use the
canonical financial operations for corrections.

## Evidence

- [Canonical manual payment transaction](../../../packages/portal-data/src/payments/admin.ts)
- [Compatibility pending-record insert](../../../packages/portal-data/src/dues/admin.ts)
- [Dues status read](../../../packages/db/src/queries/payments.ts)

Tests should update an existing unpaid status row after a canonical payment,
include the explicit camp year, and prove read retries never issue another credit.

## Related

- [Dues and payments](../../intent/feature-dues-and-payments.md)
- [BRC administration](../../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)

## Status
- **Created**: 2026-10-25
- **Status**: Active
