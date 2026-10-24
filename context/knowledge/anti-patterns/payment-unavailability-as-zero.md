# Anti-pattern: Turning unavailable payment data into zero

## Wrong shape

Returning an empty dues array after an API failure, using `Number(null)`, or
substituting the current calendar year when no camp year exists can make an
unavailable balance appear paid. Replacing an unknown history status with
`completed` invents a payment acknowledgement.

## Correct shape

Keep read failures and missing configuration separate from successful empty
results. Require the verified member and configured year, preserve nullable
financial values, and show an unavailable state when the balance cannot be
established. A real zero comes from a successful canonical read. Opening a
provider page or receiving a widget callback can trigger that read but cannot
confirm settlement itself.

## Related

- [Dues and payments](../../intent/feature-dues-and-payments.md)
- [Shared portal decision](../../decisions/058-shared-camp-portal-components.md)
- [Consumer isolation](../patterns/camp-consumer-isolation.md)

## Status
- **Created**: 2026-10-24 (Phase: Learn)
- **Status**: Active
