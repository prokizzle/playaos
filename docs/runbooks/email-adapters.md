# Configuring email adapters

Sending and receiving are independent camp integrations (ADR-117). A provider selection is
not a provider activation. Do not move an existing domain/subscription until ownership,
in-flight events, sender permissions and the controlled reply rehearsal are accepted.

## Configuration

Use the existing privileged `saveIntegrationCredentialsToVault` helper. A sending integration
uses category `transactional`. Both SES and Resend accept `fromAddress` and `fromName`; SES
also accepts region, configurationSetName and optional AWS credentials. An explicit sender
uses direct dispatch rather than the shared worker's global credentials. Resend sender
addresses must be verified in the selected Resend account; SES identities must authorize the
selected AWS principal. Existing integrations without an explicit sender retain compatibility.

Receiving configuration lives inside the selected integration's Vault JSON under `receiving`.
If a provider handles both directions, store both configurations in the same integration row
(the existing organization/provider identity remains unique). If it only receives, use category
`receiving` so it is not selected as the ordinary transactional sender.

- Resend `receiving`: `{apiKey, webhookSecret}`. These are the receiving account's key and
  endpoint signing secret, not global environment overrides.
- SES `receiving`: `{region, topicArn, bucket, prefix, credentials?}`. Credentials, when supplied,
  are an AWS SDK `{accessKeyId, secretAccessKey, sessionToken?}` object with GetObject permission
  for the configured prefix. Otherwise the server's runtime AWS credential chain is used.

Then use the privileged `configureEmailReceiving(orgId, config)` helper:

```ts
await configureEmailReceiving(orgId, {
  enabled: false,
  provider: "ses", // or "resend"
  inboundDomain: "updates.example.com",
  integrationId: receivingIntegrationId,
  forwardingIntegrationId: sendingIntegrationId,
});
```

The helper checks that both integrations are active, camp-owned and Vault-backed, then changes
only `organizations.settings.emailReceiving`. Callers must authorize camp administration before
using this server-only helper. Never expose Vault values through a public API or browser form.
Provider-specific credentials are validated by the adapters before receipt processing or dispatch.

Invalid explicit configuration fails closed. `enabled: false` suppresses advertised reply routes
and rejects receiving. Absence of `emailReceiving` preserves the legacy environment-based path;
an explicit camp configuration disables that camp's legacy receiving handler. Manual reply-based
invitations and applicant thread messages require working reply routing, so disabled/invalid
explicit configuration blocks those operations rather than silently advertising a legacy address.
Ordinary outbound messages and external scheduling do not require the reply route.

## Receiving setup

The endpoint is `https://{camp}.{base-domain}/api/webhooks/email/{provider}`. The host resolves
the camp; recipient ids never select a tenant. No platform host or multi-level subdomain is accepted.

For Resend, subscribe the selected account's `email.received` events to its `resend` endpoint.
The adapter verifies Svix, fetches the matching body, and normalizes the event. Keep old delivery
status subscriptions on their existing route until their ownership is reconciled separately.

For SES, use the inbound MX in the selected region. Create a receipt rule whose S3 action writes
the complete mail to the configured bucket/prefix and publishes its notification to `topicArn`.
Subscribe the `ses` endpoint to that SNS topic. The adapter verifies the SNS signature and pinned
topic/certificate host. A valid subscription confirmation is acknowledged only for that topic.
S3 object names must be exactly `prefix + SES mail.messageId`; envelope recipients come from
the signed SES receipt, not untrusted MIME To/Cc headers. The current MIME size limit is 1 MiB;
attachments are not imported. Configure an SNS subscription dead-letter queue and alarm so
oversized/failed deliveries are retained for reconciliation. Do not use the SNS action's smaller
inline-body mode or pass arbitrary object URLs to this endpoint.

Coordinate any existing Resend/AWS receiving rules: multiple AWS accounts can process the same
domain. The MX record alone does not identify the owning account. Preserve Google Workspace's
root-domain MX when using a dedicated reply subdomain.

## Forwarding and recovery

Apply migration `20261021031741` and its separate validation `20261021040905` before selecting SES receiving. Deploy portal and API before
enabling a camp. Configured replies commit the conversation and forwarding intent atomically in
the existing receipt ledger, without resolving forwarding credentials on the receiving path.
The worker pins sender/account configuration immediately before its first dispatch. Unavailable
forwarding cannot prevent the incoming conversation from being saved. New intents use the separately selected sending integration; legacy
in-flight pgmq forwards retain their old delivery path and must drain under their original owner.

The existing machine-only Node jobs route exposes `application-reply-forwards`. It ships with
**no schedule**. Use the ADR-089 no-send ping/ledger checks and explicitly configure its invoker
only during an accepted rollout. A job invocation may send real mail; do not use it as a probe.

The receipt payload's `replyDelivery` contains identifiers and state, not credentials or a second
copy of the body. `sent` is terminal. Resend retries reuse one receipt-derived key, with at most
three attempts inside the original 23-hour deadline. SES disables SDK retries and commits a
send-once marker; an ambiguous result or abandoned dispatch becomes `uncertain` and is never
automatically resent. Configuration/recipient failures before dispatch become `blocked` so they
cannot starve the queue. Transient database/Vault preparation failures keep the intent retryable
with a one-minute backoff. An existing send-once marker is preserved across those failures.
Job stats report failures and uncertainty; inspect those alongside
`webhook_logs.error_message` and the receipt's pinned integration/provider.

The sender fingerprint pins its Vault configuration at first dispatch. Editing or rotating that
configuration after a dispatch attempt requires reconciliation rather than implicit failover. Before
the first dispatch, the integration id remains fixed and repaired credentials can be loaded. For a blocked,
never-dispatched intent, repair the configuration/recipient and deliberately re-authorize it.
For an uncertain intent, first inspect the selected provider's acceptance/delivery record. Do not
reset status, extend sendBefore or change the key/provider to force another send. A sent forward
directs interviewer replies to the applicant; this is not a bidirectional relay.

## Acceptance

Before enabling, rehearse one authorized mailbox through the selected receiving/sending pair,
including duplicate notification delivery, cross-camp rejection, sender verification, conversation
visibility and interviewer Reply-To. Confirm new credentials do not change unrelated camp mail.
Code tests do not establish DNS, provider permissions, webhook ownership or production delivery.

References: [ADR-117](../decisions/117-configurable-email-adapters.md),
[AWS receipt notifications](https://docs.aws.amazon.com/ses/latest/dg/receiving-email-notifications-contents.html),
[AWS SNS validation](https://github.com/aws/aws-js-sns-message-validator),
[MailParser](https://nodemailer.com/extras/mailparser).

## Retry header schema rollout

Apply `20261021042437_email_retry_reply_to.sql` before deploying the API or queue consumer changes. The nullable additive column preserves Reply-To through persisted retries; historical rows retain their previous behavior. No receiving configuration or schedules are enabled by this migration.
