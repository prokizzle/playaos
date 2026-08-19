# Decision: Givebutter is the ledger of record for refunds

## Context

A local refund written without checking Givebutter can make a still-captured payment look unpaid.

## Decision

Portal refunds against a Givebutter transaction are allowed only after Givebutter shows a refunded line. See [ADR-081](../../docs/decisions/081-givebutter-refund-ledger-of-record.md).

## Related

- [Feature: Dues and Payments](../intent/feature-dues-and-payments.md)
- [Decision: Payments and Dues Approach](./006-payments-and-dues.md)
- [ADR-081](../../docs/decisions/081-givebutter-refund-ledger-of-record.md)

## Status
- **Created**: 2026-08-18 (Phase: Build)
- **Status**: Accepted
