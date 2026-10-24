# Feature: Member dues

## What

Members see their camp-year dues balance and can open the camp's configured
payment destination. A missing balance, unavailable camp year or failed read
shows unavailable information rather than claiming no money is owed.

A zero balance is distinct from a recorded payment. Opening checkout does not
confirm settlement, and an unconfigured provider does not enable collection.

## Why

Members need a trustworthy answer about their obligations and an attributed way
to pay without mistaking outages or incomplete records for payment completion.

## Acceptance criteria

- Dues belong to the signed-in member and the configured camp year.
- Reads include all returned pages and reject mismatched identity or year.
- Missing amounts remain unknown; successful empty results remain distinct.
- Only a positive, known balance offers payment. Zero without paid status uses
  neutral wording rather than a payment confirmation.
- Provider configuration comes from the camp; checkout launch is separate from
  canonical confirmation and does not activate an integration.

## Related

- [Shared portal decision](../../../../context/decisions/058-shared-camp-portal-components.md)
- [Dues intent](../../../../context/intent/feature-dues-and-payments.md)
- [Unavailable payments are not zero](../../../../context/knowledge/anti-patterns/payment-unavailability-as-zero.md)
- [Root changelog](../../../../context/evolution/changelog.md)

## Status
- **Created**: 2026-10-24
- **Status**: Active; authenticated staged acceptance remains separate.
