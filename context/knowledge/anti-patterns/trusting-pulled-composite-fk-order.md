# Anti-pattern: Trusting pulled composite foreign-key order

## Problem

Drizzle introspection of the canonical event expansion emitted local columns `[orgId, eventId]` referencing `[events.id, events.orgId]`. The actual database constraint references `[events.orgId, events.id]`. Both columns are UUIDs, so typechecking does not detect the reversed ownership mapping. Generated unique/index column order is not a reliable guide to FK pairing.

## Correct approach

Keep the hand-maintained domain schema aligned with the actual database. Compare each local/target column pair from `pg_constraint.conkey/confkey` with Drizzle metadata in ordinal order after a pull. Re-home the generated fields into their domain module and apply the repository's other post-pull fixes; do not replace the compatibility barrel or restore explicit non-default opclasses.

The [runtime event test](../../../packages/db/src/__tests__/events.integration.test.ts) compares the actual catalog with the Drizzle foreign-key representation. This verifies the independent schema layers rather than asserting a source string.

## Related

- [ADR-128](../../../docs/decisions/128-canonical-organization-events-and-participation.md)
- [Decision index](../../decisions/065-canonical-event-operations.md)
- [Schema-domain pattern](../patterns/schema-domain-imports.md)

## Status

- **Created**: 2026-10-28 (Phase: Learn)
- **Status**: Active
- **Note**: Observed with drizzle-kit 0.31.11 against the isolated event expansion database.
