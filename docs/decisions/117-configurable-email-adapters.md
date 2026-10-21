# ADR-117: Independently configured receiving and sending adapters

## Context

Outbound mail has an EmailProvider interface, but ADR-113 binds applicant receiving and
forwarding to Resend. Camps need to choose SES or Resend without changing application logic.
The owner requested configurable integrations rather than a platform-wide provider choice.

## Decision

Retain the existing outbound providers. Add a receiving adapter contract whose authenticated
events normalize to provider, provider message identity, sender, envelope recipients, subject,
and body. One application service owns routing, tenant checks, receipt deduplication and
conversation writes. Resend verifies Svix and retrieves the body; SES verifies SNS against a
configured topic and reads MIME from a configured S3 bucket/prefix. No event-supplied URL or
credential selects a destination. SES receipt rules must write S3 before publishing SNS.

An opt-in organization `settings.emailReceiving` selects the receiving provider, integration
id, inbound domain and forwarding integration id. Both integrations must be active, camp-owned,
and Vault-backed. Receiving and sending selections are independent. Invalid explicit selection
fails closed; it never falls back to another account. Existing unconfigured Resend routes and
in-flight queue messages retain compatibility until their ownership is explicitly retired.

New configured replies atomically commit their conversation and a forwarding intent in the
receipt's payload. A bounded Node scheduled job resolves the selected sender from Vault and
dispatches those intents. Payloads contain only message/profile/integration identifiers and
delivery state, not secrets or a second copy of message bodies. The forwarding
integration id is pinned at receipt. Provider and sender/account configuration are pinned when the worker
prepares its first dispatch; retries do not silently fail over to another provider. Forwarding
configuration failures cannot roll back a received conversation. Transient preparation failures
retain retryable intent with backoff, while explicit configuration errors require repair.

Commit send intent before contacting the provider. Resend may retry the same key only within
the original conservative 23-hour window. SES sends once with SDK retries disabled; a crash or
ambiguous error leaves an uncertain intent for operator reconciliation. It must never retry
blindly or be passed to the generic email retry registry. Provider capability differences are
explicit, not hidden behind a false exactly-once promise.

No AWS rules, DNS, subscriptions, receiving configuration or schedules are activated by this
change. Signature verification, tenant routing, message normalization and durable dispatch
must pass tests before a controlled delivery rehearsal and coordinated provider switch.

## Alternatives

Selecting a global environment key changes unrelated camps. Duplicating the application workflow
in provider routes causes drift. Treating SES as supporting Resend idempotency risks duplicates.
A Lambda bridge adds another deployable component when SNS and S3 can be consumed directly.

## Related

- [Communications](../../context/intent/feature-communications.md)
- [Inbound replies](113-inbound-application-replies.md)
- [SES senders](115-per-camp-ses-senders.md)

## Status
- **Created**: 2026-10-20
- **Status**: Accepted
- **Note**: Implements the owner's request; supersedes ADR-113's provider coupling for opt-in configurations.
