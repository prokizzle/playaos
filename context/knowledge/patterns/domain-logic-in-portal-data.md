# Pattern: Domain Logic in portal-data

## Description

Business rules live in `@playa-os/portal-data`. Every delivery surface — server actions, REST,
embed API — is a thin adapter over it.

## When to Use

Whenever a rule must hold regardless of how the request arrived.

## Pattern

Put authorization checks, allowlists, and invariants in the domain function. Adapters shape input
and output only; they never decide what may be written.

When the domain layer needs something it cannot import (an app-level concern such as sending
email), it returns a signal and the adapter acts on it.

## Example

The domain function owns both boundaries; the action only shapes form input:

```ts
// apps/portal/src/app/member/group/actions.ts
/**
 * Authorization lives in `addMemberToGroup` — it resolves the caller's led group via
 * `getLeadGroup` and refuses when they lead none, so a non-leader can't reach the write.
 * The org comes from the session, never the form.
 */
const result = await addMemberToGroup({ orgId, leaderProfileId: profileId, email, firstName, lastName });
if (!result.ok) return { success: false, error: result.error };

// The invite email is deliberately the caller's job: portal-data can't import the portal-app
// helper, so the domain fn returns `created` and the adapter acts on it.
if (result.value.created) await enqueueInviteEmail(dbAdmin, { /* … */ });
```

## Files Using This Pattern

- `packages/portal-data/src/queries/**` — domain layer
- `apps/portal/src/app/**/actions.ts` — server-action adapters
- `services/api/src/routes/v1/**` — REST adapters

## Related

- [Canonical event decision](../../decisions/065-canonical-event-operations.md) — event adapters will share these domain boundaries

- [Anti-pattern: Global client inside a transaction](../anti-patterns/global-client-inside-transaction.md)

- [Feature: Shifts and Labor](../../intent/feature-shifts-and-labor.md)
- [Feature: Membership Lifecycle](../../intent/feature-membership-lifecycle.md)

- [Decision: Monorepo Architecture](../../decisions/002-monorepo-architecture.md)
- [Decision: API Paradigm](../../decisions/010-api-paradigm.md)
- [Pattern: Server Action Authorization](server-action-authorization.md)
- [Pattern: Org Integration Tenant Flag](org-integration-tenant-flag.md) — how a camp-tenant integration in portal-data resolves its per-camp config and fails closed

## Status
- **Created**: 2026-07-29
- **Status**: Active
