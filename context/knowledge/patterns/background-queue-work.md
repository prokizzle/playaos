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

## Atomic preparation and safe sends

`sendCampBroadcast` commits the broadcast, recipient snapshot and `pgmq_send` through the same transaction. The worker records each prepared recipient and creates a provider draft with `send: false`. It commits `send_pending` before sending; retries reconcile that identifier instead of sending again. Never enqueue through a separate connection inside the row transaction.

```ts
await tx.execute(
  sql`select public.pgmq_send(${pgmqName("broadcast_preparation")}, ${JSON.stringify(payload)}::jsonb)`,
);
```

## Reply-only provider credentials

For `interview_reply_forward`, select the dedicated reply credential before validating the stable key and retry deadline. Ordinary mail retains its existing provider choice. An absent dedicated key can use the existing global key; an explicitly blank dedicated key fails closed. Never activate a global provider override just to enable one queued workflow.

```ts
const globalResendKey = Deno.env.get("RESEND_API_KEY");
const resendApiKey = message.emailType === "interview_reply_forward"
  ? (Deno.env.get("RESEND_APPLICATION_REPLIES_API_KEY") ?? globalResendKey)?.trim() || undefined
  : globalResendKey;
const idempotencyKey = keyedEmailOptions(message, resendApiKey);
```

## Files Using This Pattern

- `packages/queue/**` — the queue package
- `supabase/functions/process-queue/consumers/**` — the queue consumers
- `apps/portal/src/lib/members/invite-email.ts` — enqueue helper

## Related

- [Decision: Inbound application replies](../../decisions/053-inbound-application-replies.md)


- [Decision: Durable broadcast preparation](../../decisions/052-durable-broadcast-preparation.md)

- [Decision: Email and Notification Providers](../../decisions/008-email-and-notifications.md)
- [Feature: Communications](../../intent/feature-communications.md)
- ADR: [045](../../../docs/decisions/045-queue-package-extraction.md)
- ADR: [083](../../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md)
- ADR: [089](../../../docs/decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md) — scheduled work that needs Node will run on a `services/api` route that pg_cron invokes, not on a queue (built switched off in PLA-1185 PR 3)
- [Decision: Scheduled Jobs That Need Node Run on services/api](../../decisions/031-node-scheduled-jobs-via-api.md)

## Status
- **Updated**: 2026-10-19 (reply-only provider credentials)
- **Created**: 2026-07-29
- **Status**: Active
