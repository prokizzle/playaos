# ADR-113: Inbound application replies

## Context

Manual interview invitations advertise reply addresses. Delivery-status tracking alone does not
preserve applicant conversations. Resend receiving events carry metadata, not the message body.

## Decision

For explicitly configured camps, [ADR-117](117-configurable-email-adapters.md) supersedes this
decision's Resend-only receiving and forwarding coupling. The path below remains compatibility
for unconfigured camps and existing in-flight forwards until a coordinated migration.

Verify the existing Resend webhook signature, validate receiving metadata, and retrieve the body
from the fixed Resend Receiving API endpoint. Resolve the camp from the portal request host and
require the configured inbound domain and an application in that camp. Old invitation IDs may
resolve through that camp's `migration_id_map` entry for `applications`; the resulting application
is rechecked against the same camp. Do not trust recipient
IDs as authorization or use an application from a different camp.

Commit a webhook receipt, inbound message, and email forwarding queue entry in one transaction,
serialized by a transaction advisory lock on the received email ID. The received email ID is the
stable deduplication identity even if delivery IDs differ. Queue insertion uses the same database
transaction, not a separate HTTP RPC. A failed transaction is retried by the webhook provider.

Forwarded emails use the validated single sender mailbox as Reply-To, not the application inbound
address. Interviewer replies go directly to that mailbox and are not automatically captured in the
portal conversation. A bidirectional mail relay is outside this change. Reject malformed sender
addresses and application routing addresses before database or provider work.

Forward escaped plain text (HTML-only bodies are displayed as escaped source) to the assigned
interviewer's camp profile. Use a stable Resend idempotency key and a conservative 23-hour retry
deadline. The portal and worker prefer `RESEND_APPLICATION_REPLIES_API_KEY` for receiving-body retrieval and application-reply forwarding, with the existing `RESEND_API_KEY` as a compatibility fallback. An explicitly blank dedicated key fails closed. Ordinary queued mail never uses the dedicated reply key, so provisioning reply support cannot change its SES sender/provider. Reply-forward messages require a stable idempotency key even when the payload is malformed. These keyed messages require Resend; failures stay on pgmq's bounded retry/DLQ path,
not the generic retry registry that would discard their key. After the deadline they fail closed
for operator reconciliation. This does not claim unlimited exactly-once provider delivery.

## Alternatives

Direct sending inside the webhook cannot atomically commit a conversation and external send.
A separate enqueue HTTP call permits committed messages without forwarding jobs. Neither is used.

## Validation and operations

Exercise malformed recipients, cross-camp lookup, duplicate IDs, transaction failures and body
retrieval failures. Provider subscription changes, authorized end-to-end mail rehearsal and old
in-flight delivery disposition remain cutover gates; deploying code does not complete them.

## Related

- [Communications](../../context/intent/feature-communications.md)
- [Membership lifecycle](../../context/intent/feature-membership-lifecycle.md)


## Provider references and rollout order

- [Receiving API](https://resend.com/docs/api-reference/emails/retrieve-received-email)
- [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)

The portal defaults receiving events to an uncached 503 without database or worker activity unless
`RESEND_APPLICATION_REPLIES_ENABLED=true`. This gates coordinated deployment even if an existing
provider subscription already sends receiving events. Signature validation still happens first;
outgoing delivery tracking is unchanged.

Verify the deployed `process-queue` entrypoint and keyed-email dependencies before routing
`email.received` subscriptions to the portal. Verify the same receiving/forwarding account credential in portal and worker, its verified From address, inbound
domain and base domain. Preserve imported message IDs. Enable the portal gate only after worker, configuration and existing
subscription/replay ownership verification, within the authorized acceptance/cutover plan. Do not extend a queued forward's original
`sendBefore` or replay its DLQ entry with a new key without reconciling the provider outcome.

## Status
- **Updated**: 2026-10-19 (reply-only provider credentials)
- **Created**: 2026-10-16
- **Status**: Accepted
