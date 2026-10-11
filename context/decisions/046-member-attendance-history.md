# Member attendance history replacement

[ADR-105](../../docs/decisions/105-member-attendance-history-replacement.md) records the additive authenticated profile contract.

## Decision

Replace selected personal attendance years within the profile transaction. Serialize replacements with an organization-scoped member lock; update attendance flags rather than deleting annual records. Preserve future planning rows and let explicit annual fields take precedence.

## Related

- [Membership lifecycle](../intent/feature-membership-lifecycle.md)
- [Public API](../intent/feature-public-api-and-embeds.md)

## Status

- **Created:** 2026-10-09
- **Status:** Accepted; deploy the API contract before enabling mobile writes.
