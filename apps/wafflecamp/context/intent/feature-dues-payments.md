# Feature: Dues & Payments

## What
Camp dues collection via Givebutter (hosted checkout + webhooks). Records payments, activates membership when paid, resolves the paying member reliably, and supports manual refunds.

## Why
Givebutter handles PCI-compliant, nonprofit-friendly checkout and donor management. Webhook-driven recording keeps the app's database the authoritative ledger of who has paid base/RV dues.

Members can review their dues status and payment history without leaving the Waffles member portal. Unknown payment states remain unknown; opening checkout never confirms payment. Hosted dues and RV-fee destinations continue to handle collection.

## Acceptance Criteria
- Givebutter `ticket.created` (= dues) records a `dues_payment` and triggers membership activation when paid.
- The paying member is resolved by `payments.user_id`, not email (emails drift between Givebutter and profiles).
- Refunds: a `refund.created` webhook records a refund event when Givebutter sends one; refunds can also be issued manually via the Givebutter dashboard / portal.

## Related
- [Shared camp portal workflows](../../../../context/decisions/058-shared-camp-portal-components.md)
- [Decision: Mobile dashboard parity foundation](../decisions/013-mobile-dashboard-parity.md)
- [Project Intent](project-intent.md)
- [Decision: Dues & Payments](../decisions/004-dues-payments.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Draft

## Related mobile parity
Members can read their current dues, available checkout options and assigned scholarship through the mobile
experience; unavailable checkout workflows offer the camp website without claiming payment state.

- [Decision: Remaining mobile API parity](../decisions/016-mobile-api-parity.md)
