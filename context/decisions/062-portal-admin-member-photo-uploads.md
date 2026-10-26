# Decision: Portal administrator member photos

Bind the target profile to independently authorized full-admin actions. Transfer
photo bytes through existing signed storage uploads and commit only the directory
photo key, preserving the retained original. See [ADR-126](../../docs/decisions/126-portal-admin-member-photo-uploads.md).

## Related

- [Membership lifecycle](../intent/feature-membership-lifecycle.md)
- [Authentication](../intent/feature-authentication.md)
- [Server Action pattern](../knowledge/patterns/server-action-authorization.md)

## Status

- **Created**: 2026-10-26 (Phase: Build)
- **Status**: Accepted
