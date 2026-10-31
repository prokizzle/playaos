# Pattern: Transaction-aware migration rehearsal

## Description

Backfill stages can run either as standalone transactions or inside one rollback-only rehearsal transaction.

## When to Use

Use this shape when a migration preflight must run multiple existing backfill stages in order, inspect their combined result, and guarantee that none of their writes persist.

## Pattern

Keep the transaction choice in one helper. A standalone runner owns its transaction; a runner called with a transaction client participates in that outer transaction. Rollback-only mode uses a savepoint when a single stage is dry-run inside an existing transaction.

```ts
export function inEventBackfillTransaction<T>(
  database: Sql | TransactionSql,
  apply: boolean,
  operation: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  if ("begin" in database) return database.begin(operation);
  if (apply) return operation(database);
  return database.savepoint(operation);
}
```

The rehearsal passes the transaction client to each stage with `apply: true`, collects the combined unresolved mapping report, and throws a private sentinel before the outer transaction exits. The outer transaction rolls back the staged writes as a unit. Do not run nested stage transactions on a transaction client that has no `begin` method, and do not swallow a database error as if it were the rollback sentinel.

## Files Using This Pattern

- `scripts/event-backfill-transaction.ts`
- `scripts/backfill-canonical-events.ts`
- `scripts/backfill-event-operations.ts`
- `scripts/backfill-event-finances.ts`
- `scripts/backfill-event-logistics.ts`
- `scripts/preflight-canonical-event-backfill.ts`

## Related

- [Decision: canonical event operations](../../decisions/065-canonical-event-operations.md)
- [Feature: event operations](../../intent/feature-event-operations.md)
- [ADR-128](../../../docs/decisions/128-canonical-organization-events-and-participation.md)
- [Migration preflight and recovery runbook](../../../docs/runbooks/canonical-event-migration.md)

## Status

- **Created**: 2026-10-31 (Phase: Build)
- **Status**: Implemented for the canonical event backfill stages; isolated integration coverage verifies rollback and staged recovery.
