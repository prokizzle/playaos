import type { Sql, TransactionSql } from "postgres";

export function inEventBackfillTransaction<T>(
  database: Sql | TransactionSql,
  apply: boolean,
  operation: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  if ("begin" in database) return database.begin(operation);
  if (apply) return operation(database);
  return database.savepoint(operation);
}
