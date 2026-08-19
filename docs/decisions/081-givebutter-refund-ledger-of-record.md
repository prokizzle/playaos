# ADR-081: Givebutter is the ledger of record for refunds

**Status**: Accepted
**Date**: 2026-08-18
**Context**: PLA-1130 / waffles-admin #598. The portal refund dialog could write a local refund on an operator's say-so. A false refund (Givebutter still captured, local row unpaid) sent dues nudges for money that was never returned.

## Decision

For any payment that carries a Givebutter transaction id, the portal may record a refund only after Givebutter confirms a refunded line. An API outage blocks the write. Manual payments (no Givebutter id) remain refundable without that check.

Reconciliation detects the inverse mismatch (local `refunded`, Givebutter not refunded) and reports it. It does not auto-correct.

## Rationale (or "Why X over Y")

Givebutter already processed the money. Local state that leads Givebutter recreates the incident. Falling back to trusting the operator during an API outage is the same optimism. Auto-correcting from a single API read is also one-sided trust; remaining mismatches are finite once the write gate exists.

## Consequences

### Good
- A Givebutter-originated payment cannot look unpaid locally unless Givebutter shows a refund.
- Manual cash/check refunds still work.

### Bad
- Operators who refund outside Givebutter cannot record it in the portal until Givebutter reflects it.
- Reconciliation is detection-only; a human still decides what to do with a mismatch.

## What we considered and rejected

- **Warn but still write** — that is the path that caused the incident.
- **Auto-correct local status from one API read** — same one-sided trust; the remaining population is small and worth human eyes.

## Related

- Linear: [PLA-1130](https://linear.app/feelingmindful/issue/PLA-1130)
- [Feature: Dues and Payments](../../context/intent/feature-dues-and-payments.md)
- [Decision: Payments and Dues Approach](../../context/decisions/006-payments-and-dues.md)
- [ADR-026 Givebutter direct integration](026-givebutter-direct-integration.md)
