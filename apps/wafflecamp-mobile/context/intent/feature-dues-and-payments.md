# Feature: Dues and payments

## What
Members review dues and payment history, select an eligible contribution tier, complete checkout, and see payment confirmation once verified.

## Why
Make camp contributions understandable and reduce uncertainty about what a member owes or has paid.

When payment preparation is unavailable, members can retry. When the camp requires website
payment, they can continue there and sign in independently.

## Acceptance Criteria
- [x] Members can view payment totals and history.
- [x] Tier selection respects the applicable minimum.
- [x] Checkout offers retry or a browser alternative when it fails to load.
- [x] Confirmation depends on verified payment status.

## Related
- [Decision: Remaining member API boundaries](../decisions/015-remaining-member-api-boundaries.md)
- [Project Intent](project-intent.md)
- [Decision: Checkout and document service boundaries](../decisions/006-checkout-and-document-services.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Decision: Native permissions, notifications, and lifecycle handling](../decisions/007-native-integrations.md)
- [Pattern: Guarded domain transitions](../knowledge/patterns/guarded-state-machines.md)
- [Pattern: Foreground/background subscription cleanup](../knowledge/patterns/lifecycle-subscriptions.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
