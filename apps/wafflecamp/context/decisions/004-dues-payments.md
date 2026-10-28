# Decision: Dues & Payments Technical Approach

## Context
Collecting camp dues and keeping an authoritative payment ledger.

## Decision
Use Givebutter hosted checkout. Process webhooks (`ticket.created` = dues, `transaction.succeeded`, `refund.created`) in `src/lib/webhooks/givebutter.ts`; `src/lib/givebutter/processors/process-ticket.ts` records a `dues_payments` row (`item_type: "ticket"`) and calls `activateIfPaid()`. Resolve the paying member by `payments.user_id` (not email — Givebutter sends the donor account email which drifts from `profiles.email`). Refunds are recorded via the `refund.created` handler when Givebutter sends one; the portal/dashboard also issues refunds manually.

## Rationale
Givebutter covers PCI + nonprofit donor management; webhook-driven recording keeps the DB the source of truth for base/RV dues. Resolving by user_id avoids mis-attributing payments on email drift.

## Alternatives Considered
- **Stripe** — more dev effort + PCI scope; Givebutter is nonprofit-oriented with donor management.
- **Manual payment tracking** — error-prone, no ledger.

## Outcomes
[To be updated in Step 3: Learn]

## Related

- [Anti-pattern: Filtering mapped browser stacks](../../../../context/knowledge/anti-patterns/filtering-source-mapped-browser-stacks.md)
- [Project Intent](../intent/project-intent.md)
- [Feature: Dues & Payments](../intent/feature-dues-payments.md)
- [Decision: Tech Stack](001-tech-stack.md)


## Diagnostic outcome — 2026-10-28 (PLA-1069)

Preserve the browser filter's first-party stack guard. The raw Givebutter fetch event contains an app-bundle frame that maps server-side to Sentry's fetch instrumentation; the browser cannot safely distinguish it from actual application code. Regression fixtures retain that ambiguous raw stack and mixed/unknown faults. All six mapped events across WAFFLES-ADMIN-8T and WAFFLES-ADMIN-9P were vendor-only network failures, so those exact issue groups are archived with automatic reopening on escalation instead of adding a blanket client filter. Portal matches were genuine database faults and remain reportable.

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Accepted
