# Decision: Per-camp SES senders

## Decision

Use a camp-scoped SES sender and optional AWS credentials stored in Vault; shared
queue dispatch cannot represent these settings, so configured SES mail uses the
existing direct-send/retry path. An optional configuration set selects event routing
per send without changing the identity default shared with legacy senders. See [ADR-115](../../docs/decisions/115-per-camp-ses-senders.md).

## Related

- [Communications](../intent/feature-communications.md)
- [Email providers](008-email-and-notifications.md)

## Status
- **Created**: 2026-10-17 (Phase: Build)
- **Status**: Accepted
