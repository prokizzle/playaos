# Pattern: Background Queue Work

## Description

Work that is slow, retryable, or must not block a request goes to a queue consumed by a worker,
not inline in a server action.

## When to Use

Email sending, document generation, external synchronisation, and anything with a failure mode
worth retrying.

## Pattern

Enqueue with a Zod-validated payload; a consumer processes it. Failures retry rather than
surfacing as a request error.

Fire-and-forget calls from a request path still need `.catch(pushNoop)` so a rejected promise does
not become an unhandled rejection.

## Example

```ts
// apps/portal/src/app/member/group/actions.ts
// Best-effort — a failed invite is logged, not thrown, so the member still lands in the group.
try {
  await enqueueInviteEmail(dbAdmin, { orgId, profileId, email, name, origin: orgOrigin(orgSlug) });
  invited = true;
} catch (err) {
  logError(err, { action: "addGroupMemberAction.invite", extra: { orgId, profileId } });
}
```

## Files Using This Pattern

- `packages/queue/**` — the queue package
- `supabase/functions/process-queue/consumers/**` — the queue consumers
- `apps/portal/src/lib/members/invite-email.ts` — enqueue helper

## Related

- [Decision: Email and Notification Providers](../../decisions/008-email-and-notifications.md)
- [Feature: Communications](../../intent/feature-communications.md)
- ADR: [045](../../../docs/decisions/045-queue-package-extraction.md)
- ADR: [083](../../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md)
- ADR: [089](../../../docs/decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md) — scheduled work that needs Node will run on a `services/api` route that pg_cron invokes, not on a queue (built switched off in PLA-1185 PR 3)
- [Decision: Scheduled Jobs That Need Node Run on services/api](../../decisions/031-node-scheduled-jobs-via-api.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
