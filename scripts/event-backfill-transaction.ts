import type { Sql, TransactionSql } from "postgres";

export function inEventBackfillTransaction<T>(
  database: Sql | TransactionSql,
  apply: boolean,
  operation: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  // postgres.js types begin/savepoint as Promise<UnwrapPromiseArray<T>>: an array result with
  // promise elements is awaited element-wise. `operation` returns an awaited T, so that is T.
  if ("begin" in database) return database.begin(operation) as Promise<T>;
  if (apply) return operation(database);
  return database.savepoint(operation) as Promise<T>;
}
