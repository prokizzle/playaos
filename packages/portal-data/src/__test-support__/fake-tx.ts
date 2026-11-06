/**
 * A recording stand-in for a Drizzle transaction / `dbAdmin`, for unit tests. Every query chain
 * records its table, rendered WHERE and row lock, and resolves to the next queued result for its
 * table (default `[]`). `log` keeps one ordered entry per lock and write so tests can assert
 * lock order and that nothing else was written.
 */

import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect, type PgTable } from "drizzle-orm/pg-core";

const dialect = new PgDialect();

export interface RecordedQuery {
  kind: "select" | "insert" | "update" | "delete";
  table: string;
  where?: { sql: string; params: unknown[] };
  values?: Record<string, unknown>;
  set?: Record<string, unknown>;
  lock?: string;
}

export function renderWhere(where: unknown): { sql: string; params: unknown[] } | undefined {
  if (!where) return undefined;
  return dialect.sqlToQuery(where as SQL);
}

export function createFakeTx() {
  const results = new Map<string, unknown[][]>();
  const queries: RecordedQuery[] = [];
  const log: string[] = [];

  const next = (key: string): unknown[] => results.get(key)?.shift() ?? [];

  function chain(query: RecordedQuery, resultKey: () => string) {
    const self: Record<string, unknown> = {
      from: (table: PgTable) => {
        query.table = getTableName(table);
        return self;
      },
      leftJoin: () => self,
      innerJoin: () => self,
      orderBy: () => self,
      limit: () => self,
      values: (values: Record<string, unknown>) => {
        query.values = values;
        return self;
      },
      set: (set: Record<string, unknown>) => {
        query.set = set;
        return self;
      },
      onConflictDoUpdate: () => self,
      onConflictDoNothing: () => self,
      returning: () => self,
      where: (where: unknown) => {
        query.where = renderWhere(where);
        return self;
      },
      for: (strength: string) => {
        query.lock = strength;
        log.push(`lock:${query.table}:${strength}`);
        return self;
      },
      // biome-ignore lint/suspicious/noThenProperty: a Drizzle query builder is awaited as a thenable
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        try {
          return Promise.resolve(next(resultKey())).then(resolve, reject);
        } catch (err) {
          return Promise.reject(err).then(resolve, reject);
        }
      },
    };
    return self;
  }

  function start(kind: RecordedQuery["kind"], table?: PgTable) {
    const query: RecordedQuery = { kind, table: table ? getTableName(table) : "" };
    queries.push(query);
    if (kind !== "select") log.push(`${kind}:${query.table}`);
    return chain(query, () => `${kind}:${query.table}`);
  }

  const tx = {
    select: (_columns?: unknown) => start("select"),
    selectDistinct: (_columns?: unknown) => start("select"),
    insert: (table: PgTable) => start("insert", table),
    update: (table: PgTable) => start("update", table),
    delete: (table: PgTable) => start("delete", table),
    execute: async (_query: unknown) => {
      log.push("execute");
      return [];
    },
    transaction: async <T>(fn: (inner: unknown) => Promise<T>): Promise<T> => fn(tx),
  };

  return {
    tx,
    queries,
    log,
    /** Queue one result for the next `select` / `update` / `insert` on `table`. */
    queue(kind: RecordedQuery["kind"], table: string, rows: unknown[]) {
      const key = `${kind}:${table}`;
      results.set(key, [...(results.get(key) ?? []), rows]);
    },
    reset() {
      results.clear();
      queries.length = 0;
      log.length = 0;
    },
    writes: () => queries.filter((query) => query.kind !== "select"),
  };
}

export type FakeTx = ReturnType<typeof createFakeTx>;
