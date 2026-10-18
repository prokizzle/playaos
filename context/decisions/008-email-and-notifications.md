# Decision: Email and Notification Providers

## Context

The product sends both one-to-one transactional mail (approval, payment receipt, invitation) and
one-to-many campaigns (announcements, onboarding sequences). These have different delivery,
templating, and compliance characteristics.

## Decision

Split by purpose: **Resend** for transactional and personalised batch mail with typed React
templates; **Brevo** for campaigns and automated sequences, triggered by events. Delivery events
are ingested via SES → SNS → SQS (ADR-049), and retries store the rendered HTML so a resend is
byte-identical (ADR-051). Push notifications were removed; notifications are in-app only (ADR-038).

## Rationale

Transactional mail is latency-sensitive and per-recipient; campaign mail is throughput-oriented
and needs list management and unsubscribe handling. One provider doing both well is rare.

Storing rendered HTML for retries matters because re-rendering later can produce different output
if the underlying data has changed — a resend would then not match what was originally sent.

## Alternatives Considered

A single provider for both was not adopted. OneSignal push notifications were removed rather than
maintained (ADR-038).

## Outcomes

In-app-only notifications are a deliberate reduction in reach, accepted to avoid maintaining
mobile push infrastructure.

## Related

- [Decision: Per-camp SES senders](055-per-camp-ses-senders.md)
- [Project Intent](../intent/project-intent.md)
- [Feature: Communications](../intent/feature-communications.md)
- [Pattern: Background Queue Work](../knowledge/patterns/background-queue-work.md)
- ADRs: [038](../../docs/decisions/038-remove-onesignal-broadcast-only-notifications.md), [049](../../docs/decisions/049-ses-delivery-event-ingestion.md), [051](../../docs/decisions/051-email-retry-resend.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
