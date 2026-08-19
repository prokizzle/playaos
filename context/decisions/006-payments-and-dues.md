# Decision: Payments and Dues Approach

## Context

Camps collect dues and donations. Handling card data directly would impose compliance obligations
disproportionate to a small team, and most camps already use an existing fundraising provider.

## Decision

Wrap **Givebutter** rather than integrating card processing directly; the embedded dues widget
wraps Givebutter rather than Stripe Elements (ADR-040). Per-org Givebutter credentials are stored
per camp (ADR-026) and encrypted at rest via Supabase Vault (ADR-053). **Stripe** is used
separately for org-level platform billing (ADR-046).

## Rationale

Payment-card scope stays with the provider. Camps already running Givebutter keep their existing
donor history and reporting instead of migrating.

Per-org credentials follow from tenancy: each camp collects into its own account, so the platform
never becomes an intermediary holding other people's money. Credentials are encrypted because a
leaked provider key is a direct financial loss for that camp.

## Alternatives Considered

Stripe Elements for member dues was considered and rejected (ADR-040). Shared platform-level
payment credentials were not viable — camps require funds to land in their own accounts.

## Outcomes

Two distinct payment paths now exist — Givebutter for member dues, Stripe for platform billing —
which is deliberate but a known source of confusion when reading the code.

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: Dues and Payments](../intent/feature-dues-and-payments.md)
- [Decision: Givebutter is the ledger of record for refunds](./023-givebutter-refund-ledger.md)
- ADRs: [026](../../docs/decisions/026-givebutter-direct-integration.md), [040](../../docs/decisions/040-embed-dues-givebutter-wrap.md), [046](../../docs/decisions/046-stripe-billing-architecture.md), [053](../../docs/decisions/053-encrypt-integration-credentials-at-rest-vault.md), [081](../../docs/decisions/081-givebutter-refund-ledger-of-record.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
