# Decision: Camps are provisioned by platform staff only

## Context

Any signed-in account could register a new camp from the platform console (`/orgs/new`). The owner now provisions every camp personally.

## Decision

Creating an organization requires membership in `platform_staff`. The `createOrg` action checks it server-side and the `/orgs/new` layout 404s for non-staff. Sign-up calls to action on the marketing site, dashboard and platform console become "request a camp" email links. Member sign-up into an existing camp is untouched.

See [ADR-135](../../docs/decisions/135-staff-only-org-provisioning.md).

## Related

- [ADR-135](../../docs/decisions/135-staff-only-org-provisioning.md)
- [Feature: Multi-Tenancy](../intent/feature-multi-tenancy.md)

## Status
- **Created**: 2026-12-09 (Phase: Build)
- **Status**: Accepted
