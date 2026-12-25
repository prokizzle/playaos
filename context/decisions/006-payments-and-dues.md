# Decision: Payments and Dues Approach

## Context

Camps collect dues and donations. Handling card data directly would impose compliance obligations
disproportionate to a small team, and most camps already use an existing fundraising provider.

## Decision

Use external payment providers rather than integrating card processing directly. **Givebutter**
is the per-org direct dues/donation path, with the embedded dues widget wrapping Givebutter rather
than Stripe Elements (ADR-040). **Crowded** is supported for banking-enabled orgs through hosted
checkout URLs and payment webhooks. Stripe org-level platform billing (ADR-046) was removed on
2026-12-25: camps do not pay PlayaOS, which is open source (AGPL-3.0).

## Rationale

Payment-card scope stays with the provider. Camps already running Givebutter keep their existing
donor history and reporting instead of migrating.

Per-org credentials follow from tenancy: each camp collects into its own account, so the platform
never becomes an intermediary holding other people's money. Credentials are sensitive because a
leaked provider key is a direct financial loss for that camp.

## Alternatives Considered

Stripe Elements for member dues was considered and rejected (ADR-040). Shared platform-level
payment credentials were not viable — camps require funds to land in their own accounts.

## Outcomes

Two payment paths exist: Givebutter for direct member dues/donations and Crowded for
banking-enabled member checkout. A third path, Stripe for platform billing, was removed on
2026-12-25. The `organizations` plan and `stripe_*` columns stay in the schema until a later
cleanup, but no code reads or writes the Stripe columns.

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: Dues and Payments](../intent/feature-dues-and-payments.md)
- [Decision: Givebutter is the ledger of record for refunds](./023-givebutter-refund-ledger.md)
- Guide: [Crowded integration](../../docs/guides/crowded-integration.md)
- ADRs: [026](../../docs/decisions/026-givebutter-direct-integration.md), [040](../../docs/decisions/040-embed-dues-givebutter-wrap.md), [046](../../docs/decisions/046-stripe-billing-architecture.md), [053](../../docs/decisions/053-encrypt-integration-credentials-at-rest-vault.md), [081](../../docs/decisions/081-givebutter-refund-ledger-of-record.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-08-31 (document Crowded as the banking-enabled member checkout path)
- **Updated**: 2026-12-25 (Stripe platform billing removed)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
