# Global self-service account deletion

[ADR-104](../../docs/decisions/104-global-self-service-account-deletion.md) records the accepted global deletion policy.

## Decision

Verified account holders confirm cross-camp deletion at the independent auth app, which remains
retryable after camp access is removed. Personal resources and the login are removed; camp history,
signed records and financial attribution remain on anonymized detached profile tombstones. Sole
usable administrators and owners must transfer responsibility first. A durable service-only marker
blocks stale sessions and new account claims during cleanup. No retention period is invented.

## Related

- [Authentication](../intent/feature-authentication.md)
- [Multi-tenancy](../intent/feature-multi-tenancy.md)
- [Camp logistics](../intent/feature-camp-logistics.md)
- [Waffles cutover](044-waffles-cutover-open-decisions.md)

## Status

- **Created:** 2026-10-08
- **Status:** Accepted; production enablement requires migration and verified cleanup/download evidence.
