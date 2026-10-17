# Decision: Apple Session Revocation

## Decision

Use a service-only, banned-user-scoped database function to remove durable sessions after the Auth Admin ban. Fail the webhook on cleanup errors. See [ADR-114](../../docs/decisions/114-apple-session-revocation.md) for rationale, alternatives and rollout order.

## Related

- [Feature: Authentication and Access Control](../intent/feature-authentication.md)
- [Decision: Authentication Provider and Session Model](004-authentication.md)

## Status
- **Created**: 2026-10-17 (Phase: Build)
- **Status**: Accepted
