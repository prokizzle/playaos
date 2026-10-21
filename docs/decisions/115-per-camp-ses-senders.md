# ADR-115: Per-camp SES sender configuration

**Status**: Accepted
**Date**: 2026-10-17

## Context

Wafflecamp already owns an SES identity. The existing provider always sends from
info@playaos.app, even when a camp has its own SES integration. Google approval and
SheetDB are deferred and Crowded is unused for this cutover.

## Decision

Allow an explicit `fromAddress` and optional AWS SDK `credentials` object in the
camp SES integration stored in Vault (ADR-053). Credentials contain accessKeyId,
secretAccessKey and optionally sessionToken. Omitted AWS credentials retain the
SDK runtime credential chain; omitted sender retains info@playaos.app. Validate
configuration without including values in errors. Invalid explicit configuration
fails rather than falling back to another identity. Ignore per-message From overrides.
Explicit SES integrations (including name-only configuration), configured sender,
region or AWS credentials require direct dispatch: the shared
Edge email worker uses global provider settings. The resolver distinguishes an
explicit integration from a name derived for the managed fallback; the latter
retains shared-queue routing. Use the existing direct-send and
email_retries path rather than placing credentials in queue payloads. No Edge
worker or existing queued messages are changed. The org sender resolver must return
the same configured address as the provider. Explicit Vault sender name takes
precedence in both paths; otherwise use the organization sender-name setting,
then organization name. Direct SES message IDs populate ses_message_id so existing
delivery-event correlation works when provider event delivery is configured.
Only privileged integration configuration can select a sender; AWS SES still must
verify that identity and permit the supplied principal to send as it.

## Alternatives

Replacing shared AWS environment credentials would affect every camp. Hardcoding
Wafflecamp in the provider would break tenant isolation. SMTP remains an alternative
but is unnecessary for the existing SES API integration.

## Explicit event routing

Allow an optional `configurationSetName` in the Vault SES configuration and pass it
to every direct SES send, including retries. This selects an existing event pipeline
without changing the identity default used by legacy senders. Validate AWS names
(1–64 ASCII letters, digits, underscores or hyphens). Omission preserves the SES
identity default; an explicit selection requires direct dispatch. Configuration
does not enable a destination or prove delivery; verify its SNS/SQS ownership and
worker configuration before activation. The name constraint follows the
[AWS configuration-set contract](https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_CreateConfigurationSet.html).

## Operational acceptance

For new configurable receiving/forwarding integrations, see [ADR-117](117-configurable-email-adapters.md).
It replaces the Resend-only coupling below for explicitly configured camps.

No sends, provider endpoint changes or credential migration are implied. Verify SES
identity, region, sending permission and delivery ownership separately. Before
activation, verify the Node retry route, no-send ping/ledger and email-retry
schedule; recording a retry alone does not mean it will be processed. Outbound SES
does not replace inbound applicant reply receiving or its existing keyed Resend
forwarding (ADR-113); that path remains separately gated. Google/SheetDB are
future optional launches, not Waffles legacy parity blockers.

## Related

- [Communications](../../context/intent/feature-communications.md)
- [Decision index](../../context/decisions/055-per-camp-ses-senders.md)
- [Vault credentials](053-encrypt-integration-credentials-at-rest-vault.md)
