# Givebutter webhook replay — consumer auth design

**Date:** 2026-06-10
**Context:** PR #705 (PLA-720 Slices 2–5) ships `givebutter-replay.ts`, a Deno
pgmq consumer that re-posts a stored webhook payload to the portal webhook so a
failed Givebutter event can be reprocessed. As written it is non-functional and
insecure: it sends `Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}` (key
leak) plus `x-webhook-replay: true`, but the webhook route checks neither — so
the replay 401s **and** exposes the service-role key.

## How the webhook actually authenticates

`apps/portal/src/app/api/webhooks/givebutter/route.ts`:

1. Resolves the org from the `x-org-host` (or `host`) header — `host.split(".")[0]`
   is treated as the org `slug`, looked up in `organizations`.
2. Loads that org's `givebutter_integrations` row and reads `webhook_secret`
   (column is `NOT NULL`; falls back to `GIVEBUTTER_WEBHOOK_SECRET` env only when
   there is **no** integration row).
3. Calls `verifyGivebutterSignature(rawPayload, signature, secret)`.

Critically, `verifyGivebutterSignature` does **not** HMAC the payload — Givebutter
sends the secret directly, so the check is `timingSafeEqual(signature, secret)`.
The payload bytes are irrelevant to auth.

**Implication:** to pass auth, a request only needs `signature === <org secret>`
and an `x-org-host` whose subdomain is the org slug. No HMAC, no service-role key.

## Decision

**Re-sign with the org secret** — the replay consumer reads the org's
`webhook_secret`, sends it as the `signature` header plus the correct
`x-org-host`, and the request flows through the route's normal verified path.

Rejected alternatives:

- **Internal replay-token bypass** — adds a verification-skipping branch to a
  security-critical route plus a new long-lived shared secret. More surface,
  no upside here.
- **Call processors directly** — cleanest long-term, but the route's payment/
  ticket processors are not extracted yet (`TODO(PLA-656)`) and Deno↔Node
  sharing is non-trivial. Out of scope.

## Design — replay-auth fix (PR 1)

Single file changes: `supabase/functions/process-queue/consumers/givebutter-replay.ts`.
Webhook route is **unchanged**.

### Flow

```
replay queue msg { type, webhookLogId, orgId }
  → read webhook_logs row (service-role): payload, event_type, org_id
      assert row.org_id === orgId               (cross-tenant guard, keep)
  → resolve org secret + slug:
      givebutter_integrations?org_id=eq.{orgId}&is_active=eq.true
        &select=webhook_secret,organizations(slug)
      if no row: secret = GIVEBUTTER_WEBHOOK_SECRET (legacy fallback)
                 slug   = organizations?id=eq.{orgId}&select=slug
      if no secret: throw  → pgmq retry / DLQ
  → POST {PORTAL_URL}/api/webhooks/givebutter
       signature:  <org webhook_secret>
       x-org-host: {slug}.{NEXT_PUBLIC_BASE_DOMAIN}
       body:       JSON.stringify(payload)
  → non-2xx: throw
```

### Changes vs current code

- Remove `Authorization: Bearer ${SERVICE_ROLE_KEY}` and `x-webhook-replay: true`.
- Add `signature: <secret>` and `x-org-host: {slug}.{BASE_DOMAIN}`.
- Replace `PORTAL_URL ?? supabaseUrl` with a required `PORTAL_URL` (throw if unset).

### Env vars

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (DB reads only), `PORTAL_URL`
(required), `GIVEBUTTER_WEBHOOK_SECRET` (fallback), `NEXT_PUBLIC_BASE_DOMAIN`.

### Error handling

All failures throw, so the pgmq visibility-timeout redelivers and the max-retry
policy moves to the DLQ once exhausted:

- invalid `webhookLogId` / `orgId`
- webhook_log not found or `org_id` mismatch (cross-tenant)
- no integration row and no env secret
- `PORTAL_URL` unset
- replay POST non-2xx (status + body in the error)

### Known dependency (flag, do not fix here)

The webhook route still has `TODO(PLA-656)`: it verifies and returns
`200 {received:true}` but the payment/ticket processor is not re-homed, so a
valid replay currently no-ops on the portal side. The auth fix makes the request
authenticate and reach the route; actual reprocessing lands with PLA-656.

### Testing (raise the bar — consumers currently have none)

Mock `fetch` and assert:

- replay POST carries `signature === <secret>`, `x-org-host === {slug}.{BASE_DOMAIN}`,
  body === stored payload, and **no `Authorization` header / service-role key**
- `PORTAL_URL` unset → throws, no POST
- integration row missing + env secret present → uses env secret; both missing → throws
- log `org_id` ≠ message `orgId` → throws, no POST
- non-2xx replay response → throws

## Companion — webhook provisioning (PR 2, separate ticket)

Make the per-org secret authoritative instead of manually configured.

- Add `GivebutterClient.createWebhook({ url, events })`.
- At integration-connect time, create the Givebutter webhook subscription, store
  the returned **signing secret** in `webhook_secret` and the returned **webhook
  id** in a new `givebutter_integrations.webhook_id` column (migration).
- Idempotent: if `webhook_id` is set, update-or-skip rather than create a duplicate.
- Once provisioning is in place, **drop the `GIVEBUTTER_WEBHOOK_SECRET` env
  fallback** from both the consumer and the route — one clean per-org secret path.

This does **not** block the replay-auth fix: PR 1 works today with the existing
`NOT NULL` per-org secret.
