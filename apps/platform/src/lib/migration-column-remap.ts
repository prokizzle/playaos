import { getTableColumns } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

type Row = Record<string, unknown>;

/** DB-column-name → schema-property-name, cached per table (`getTableColumns` isn't free). */
const propByDbNameCache = new WeakMap<PgTable, Map<string, string>>();

function propByDbName(table: PgTable): Map<string, string> {
  let map = propByDbNameCache.get(table);
  if (!map) {
    map = new Map();
    for (const [prop, col] of Object.entries(getTableColumns(table))) map.set(col.name, prop);
    propByDbNameCache.set(table, map);
  }
  return map;
}

/**
 * Remap a migration row's keys from DB column names (snake_case, as the mapping plan addresses them)
 * to Drizzle's schema *property* names (camelCase).
 *
 * Drizzle's `.insert().values()` keys off the property names in the `pgTable` definition, not the DB
 * column names — so a plan key like `org_id` (the DB column) does not match the `orgId` property and
 * is silently dropped, leaving a NOT NULL column (e.g. `profiles.org_id`) unset and breaking the
 * whole migration import. This remap makes the columns actually persist. Keys already in property
 * form, or unknown to the table, pass through unchanged — and a property-form key wins over its own
 * DB-name equivalent if a row somehow carries both.
 */
export function toDrizzleRow(table: PgTable, row: Row): Row {
  const byDbName = propByDbName(table);
  const out: Row = {};
  // Property-form + unknown keys first, so a DB-name key can't clobber a property-form value.
  for (const [key, value] of Object.entries(row)) if (!byDbName.has(key)) out[key] = value;
  // Then remap DB-column-name keys to their property, unless that property is already set.
  for (const [key, value] of Object.entries(row)) {
    const prop = byDbName.get(key);
    if (prop !== undefined && !(prop in out)) out[prop] = value;
  }
  return out;
}

interface CanonicalColumn {
  prop: string;
  dbName: string;
  isUuid: boolean;
}

const canonicalColumnsCache = new WeakMap<PgTable, CanonicalColumn[]>();

function canonicalColumns(table: PgTable): CanonicalColumn[] {
  let columns = canonicalColumnsCache.get(table);
  if (!columns) {
    columns = Object.entries(getTableColumns(table)).map(([prop, col]) => ({
      prop,
      dbName: col.name,
      isUuid: col.columnType === "PgUUID",
    }));
    canonicalColumnsCache.set(table, columns);
  }
  return columns;
}

/**
 * The DB name of `column` on `table` as the writer reads it (`canonicalTargetRow`): a property-form
 * key (`feeTierId`) names its DB column (`fee_tier_id`); a DB name or an unknown key is itself.
 */
export function canonicalColumnName(table: PgTable, column: string): string {
  return canonicalColumns(table).find((c) => c.prop === column)?.dbName ?? column;
}

/**
 * The row the writer inserts, keyed by DB column name: for each column the property-form key wins
 * over the DB-name key (the precedence of {@link toDrizzleRow}), and a string in a uuid column is
 * lowercased. Postgres reads a uuid in any case and returns it lowercase, so an id looked up before
 * the insert must be compared lowercase too. Unknown keys pass through.
 *
 * Every pre-check that reads a row's member, parent or code id reads it from this row, and the writer
 * inserts this row, so a check always sees the id that is written.
 */
export function canonicalTargetRow(table: PgTable, row: Row): Row {
  const out: Row = {};
  const known = new Set<string>();
  for (const { prop, dbName, isUuid } of canonicalColumns(table)) {
    known.add(prop);
    known.add(dbName);
    const key = Object.hasOwn(row, prop) ? prop : Object.hasOwn(row, dbName) ? dbName : null;
    if (key === null) continue;
    const value = row[key];
    out[dbName] = isUuid && typeof value === "string" ? value.toLowerCase() : value;
  }
  for (const [key, value] of Object.entries(row)) if (!known.has(key)) out[key] = value;
  return out;
}
