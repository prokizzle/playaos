# Pattern: Configurable email receiving

## Description

Provider adapters authenticate incoming events and normalize them before shared conversation
logic. A camp's Vault-backed integrations choose receiving and forwarding independently.

## When to use

Add receiving providers or maintain application-reply integrations without branching the
application workflow on provider-specific payloads or environment keys.

## Example

From `packages/portal-data/src/email/receiving/handler.ts`:

```ts
const email = await adapter.receive(raw, request.headers, context.credentials);
if (!email) return Response.json({ received: true });
return receiveConfiguredApplicationReply(email, {
  orgId: context.orgId,
  hostname: context.hostname,
  inboundDomain: context.config.inboundDomain,
  forwardingIntegrationId: context.config.forwardingIntegrationId,
});
```

## Files using this pattern

Pass the caller's transaction through sender/domain resolution and Vault reads. Opening another
`dbAdmin` connection while concurrent requests hold receipt locks can exhaust the three-connection
pool and deadlock. The sender resolver accepts `tx`; Vault reads use `getVaultSecret(id, {db: tx})`.

Persist incoming messages without requiring forwarding credentials. Resolve and pin the sender
in the forwarding worker's first dispatch transaction. Distinguish explicit configuration errors
from transient database/Vault errors so the latter remain retryable with backoff.

- `packages/portal-data/src/email/receiving/adapters.ts` — Resend and SES normalization.
- `packages/portal-data/src/applications/receive-reply.ts` — shared tenant-scoped conversation transaction.
- `packages/portal-data/src/email/receiving/forward.ts` — pinned sender and durable forwarding states.
- `apps/portal/src/app/api/webhooks/email/[provider]/route.ts` — thin provider entrypoint.

## Related

- [Decision: Configurable email adapters](../../decisions/057-configurable-email-adapters.md)
- [Feature: Communications](../../intent/feature-communications.md)

## Status
- **Created**: 2026-10-20
- **Status**: Active
