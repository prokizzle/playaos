# Crowded integration developer guide

Crowded is the banking-enabled member-dues provider for camps that use Crowded
as their financial system of record. PlayaOS owns member, application, dues, and
add-on state; Crowded owns banking, hosted checkout, and payment delivery.

Use this guide when changing Crowded setup, approval-time contact sync, payment
page URLs, SDK payment widgets, or inbound payment webhooks.

## Source map

| Concern | Source |
|---------|--------|
| Platform integrations panel | `apps/platform/src/app/orgs/[orgId]/integrations/crowded-*.ts*` |
| Approval-time contact sync gate | `apps/portal/src/app/admin/applications/actions.ts` |
| Crowded API client and contracts | `packages/portal-data/src/crowded/{client,types}.ts` |
| Contact sync | `packages/portal-data/src/crowded/sync.ts` |
| Dues collections and intents | `packages/portal-data/src/crowded/dues.ts` |
| Payment webhook route | `apps/portal/src/app/api/webhooks/crowded/route.ts` |
| Payment webhook processor | `packages/portal-data/src/crowded/processors/process-payment.ts` |
| Public API payment-page route | `services/api/src/routes/v1/payments.ts` |
| Typed API client | `packages/api-client/src/client.ts`, `packages/api-client/src/types.ts` |
| SDK checkout widget | `packages/sdk/src/components/CrowdedPaymentWidget.tsx` |
| Schema fields | `packages/db/src/schema/{organizations,profiles,payments}.ts` |

## Data model

Crowded state is intentionally small in PlayaOS:

- `organizations.crowdedOrgId`, `crowdedChapterId`, `financialProvider`, and
  `crowdedStatus` link a camp to a Crowded organization/chapter and mark whether
  banking is active.
- `profiles.crowdedContactId` stores the Crowded contact id created from the
  PlayaOS profile. `crowdedSyncPending` marks contact batches that failed and
  need reconciliation.
- `dues_collections.crowdedCollectionId` stores the hosted Crowded collection id
  created from a PlayaOS dues collection.
- `payments.crowdedIntentId`, `crowdedPaymentId`, `duesCollectionId`, and
  `paymentUrl` connect pending intents and succeeded payment webhooks back to
  PlayaOS payment rows.

Crowded contacts are keyed with the PlayaOS `profile.id` as the idempotency key.
Payment webhook processing resolves the payer by
`profiles.crowdedContactId + orgId`, never by an email address in the webhook.

## Setup workflow

Platform users manage Crowded from the platform org integrations page.

### Connect an existing Crowded account

1. Enter the Crowded organization id and chapter id.
2. PlayaOS verifies both resources with the Crowded API.
3. The chapter must belong to the organization.
4. PlayaOS stores the ids, sets `financialProvider = "crowded"`, and maps the
   chapter status to `crowdedStatus = "active"` or `"pending_application"`.

Historical Crowded contacts, collections, and payments are not imported by this
flow. New PlayaOS-created contacts and payment events sync going forward.

### Apply for a new banking account

1. The platform form collects the legal entity fields and officer fields
   required by Crowded. The only optional field is the legal address line 2.
2. PlayaOS creates the Crowded organization.
3. PlayaOS creates the Crowded chapter for the officer.
4. PlayaOS submits the chapter application.
5. The org row is updated with `financialProvider = "crowded"` and
   `crowdedStatus = "pending_application"`.

Required server environment:

| Variable | Used by |
|----------|---------|
| `CROWDED_API_KEY` | Outbound Crowded API client |
| `CROWDED_WEBHOOK_SECRET` | Inbound webhook HMAC verification |
| `CROWDED_PAYMENT_URL` | API payment-page route for member-tagged checkout URLs |

## Approval-time contact sync

Approving an application commits the application/profile transition first. After
that commit, Crowded-enabled orgs run a best-effort readiness check before the
approval email is sent:

1. Load the org and confirm `financialProvider = "crowded"`,
   `crowdedStatus = "active"`, and `crowdedChapterId` is present.
2. Call `syncMembersToContacts()` for the approved profile.
3. Re-read the profile and verify `crowdedContactId` was written.
4. Include the member pay-dues link in the approval email only when the contact
   id exists.

If the sync call fails, the action logs `approval.crowded_sync` and still
re-reads the profile. A pre-existing `crowdedContactId` is enough to include the
payment link; a missing contact id logs `approval.crowded_sync_pending` and
sends the approval email without the link. If the readiness verification query
itself fails, the action logs `approval.crowded_sync_verify` and also sends the
no-payment-link email.

This avoids a race where a fast payer reaches Crowded checkout before the
contact id exists: the webhook resolves by contact id, and contact-not-found is
acked as non-retryable.

## Payment-page API and SDK flow

The public v1 API exposes one provider-selected payment-page endpoint. Set
`PLAYAOS_API_KEY` to a `members:read` API key, then:

```bash
curl -X POST \
  -H "Authorization: Bearer $PLAYAOS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"memberId":"00000000-0000-0000-0000-000000000000"}' \
  "https://api.playaos.app/api/v1/payments/page"
```

The API key must have `members:read`. The route resolves the org from the key,
verifies the member belongs to that org, then returns:

```json
{
  "provider": "crowded",
  "url": "https://pay.example/crowded?external_reference=00000000-0000-0000-0000-000000000000",
  "modalSupported": false
}
```

Crowded URLs use `external_reference=<profileId>`. They do not add the
Givebutter `utm_source` or `playaos_member` parameters.

Use `<CrowdedPaymentWidget memberId="..." eventId="..." />` from `@playaos/sdk` for embedded
Crowded checkout. It takes `eventId` (plus `year` for an event with no start
date) or `year` alone for annual dues, and watches only that row, so a paid
sibling event in the same year never reports success. Changing the scope ends any
polling session in progress. It fetches `client.payments.page(memberId)`, requires
`provider: "crowded"`, opens the hosted page in a new tab, and polls dues status
every 10 seconds for up to 5 minutes. `modalSupported` is `false` for Crowded;
do not try to iframe the Crowded page.

## Dues collections and intents

`createDuesCollection()` creates a PlayaOS `dues_collections` row, then attempts
to create a Crowded collection in donation mode. Donation mode keeps the
collection generic while each intent carries the member-specific requested
amount.

`createIntentsForCollection()`:

1. Loads the org and dues collection by `orgId`.
2. Requires `crowdedChapterId` and `crowdedCollectionId`.
3. Selects profiles in the org that already have `crowdedContactId`.
4. Creates one Crowded intent per eligible profile with the pre-calculated net
   amount in cents.
5. Inserts a pending `payments` row with `crowdedIntentId`, `paymentUrl`, and
   `duesCollectionId`.

Members without `crowdedContactId` are skipped. Sync contacts before creating
intents for a dues collection.

## Webhook processing

Crowded sends batched webhooks. PlayaOS verifies the raw body with
`CROWDED_WEBHOOK_SECRET`; the header may include a `sha256=` prefix, which the
route strips before verification.

Crowded is registered as one partner-level webhook, not one webhook per camp.
The request host does not determine the org. Each event resolves its org from:

```text
event.context.chapterId -> organizations.crowded_chapter_id
```

The current route handles only `collect.payment.succeeded`. It validates the
timestamp, chapter id, payment ids, contact id, amount, and payment method before
calling the processor.

The processor:

- finds the paying profile by `crowdedContactId + orgId`;
- records the succeeded payment once (`record-crowded-payment.ts`):
  - a payment already carrying the globally unique `payments.crowdedPaymentId`
    is a replay and is reused;
  - otherwise the checkout's pending row for `crowdedIntentId` is locked
    `FOR UPDATE` and completed in place: payment id, amount, method, date and
    `succeeded`. Its `userId` and `duesCollectionId` stay, because the intent
    decides who owes. A paying contact that resolves to another profile only
    logs `crowded_intent_payer_mismatch`;
  - with no checkout row (an add-on collection), a new succeeded row is
    inserted;
  - `payments_crowded_intent_id_key` (partial unique) keeps one payment per
    intent, so concurrent replays converge on one row;
- verifies a replayed payment belongs to the resolved org;
- credits matching add-on purchases when `add_ons.purchase_method = "crowded"`
  and `add_ons.external_ref = event.data.collectionId`;
- keeps refunded add-ons refunded by using an update guard on replay.

### Retry behavior

The route returns `200` for malformed or non-actionable events so Crowded does
not retry forever. These include:

- unhandled event types;
- malformed `collect.payment.succeeded` payloads;
- unresolvable `chapterId`;
- contact-not-found processor results;
- payment-org-mismatch processor results;
- invalid timestamp processor results;
- intent-already-paid processor results: a second Crowded payment on an intent
  another payment completed. It credits nothing and logs
  `crowded_intent_already_paid` for an operator.

The route returns `500` when org lookup throws or the processor reports a
retryable failure. A retry replays the whole batch, which is safe because payment
and add-on writes are idempotent.

## Current constraints and pitfalls

- **Do not send payment links before contact sync.** Webhooks resolve by
  `crowdedContactId`, so approval emails with Crowded payment links are gated on
  a verified profile contact id.
- **Do not infer org from the webhook host.** Crowded uses a partner-level
  webhook; resolve by `event.context.chapterId`.
- **Do not iframe Crowded checkout.** The SDK opens a new tab and polls dues
  status because Crowded does not provide the Givebutter-style modal path.
- **Do not add Givebutter tracking params to Crowded URLs.** The Crowded route
  uses only `external_reference`.
- **Only succeeded payment events are wired today.** Failed and refunded Crowded
  events are currently logged/acked as unhandled.
- **One payments row per intent.** Intent creation inserts a pending
  `payments` row, and the succeeded webhook completes that same row. Never
  insert a second row for an intent: the unique index refuses it.

## Targeted verification

Use these commands after changing Crowded behavior:

```bash
pnpm test apps/portal/src/app/admin/applications/application-decision-actions.test.ts --pool=forks
pnpm test apps/portal/src/app/api/webhooks/crowded/route.test.ts --pool=forks
pnpm test packages/portal-data/src/crowded --pool=forks
pnpm test services/api/src/routes/v1/__tests__/payments.test.ts --pool=forks
pnpm test packages/sdk/src/components/CrowdedPaymentWidget.test.tsx --pool=forks
```
