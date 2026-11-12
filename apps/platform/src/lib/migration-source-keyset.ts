/**
 * Keyset cursors for the source reader (playa-0i3qp.11.5.13, round twelve). A page after the first
 * asks for the rows whose primary key sorts after the last key already read, written as a PostgREST
 * `or` filter: `(a > x) or (a = x and b > y) or …`, the row-value comparison `(a, b) > (x, y)`.
 *
 * A key the filter cannot express exactly fails closed: a column name PostgREST would need quoted,
 * a value that is null or not a scalar, or a number JSON cannot carry exactly (an int8 past 2^53).
 * The caller reports it as `source_no_primary_key`.
 */

import type { SourceRow } from "./migration-runner";

/** A column name the `or` filter carries without quoting. */
const PLAIN_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Whether `key` names columns a keyset filter can carry. */
export function expressibleKey(key: readonly string[]): boolean {
  return key.length > 0 && key.every((column) => PLAIN_IDENTIFIER.test(column));
}

/** `value` as a double-quoted PostgREST filter literal, or null when it cannot be carried exactly. */
function literal(value: unknown): string | null {
  let text: string;
  if (typeof value === "string") text = value;
  else if (typeof value === "number" && Number.isSafeInteger(value)) text = String(value);
  else if (typeof value === "boolean") text = String(value);
  else return null;
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Whether every key value of `row` survived JSON decoding exactly. An int8 past 2^53 arrives rounded
 * and would be recorded as a different source id, so it is refused wherever it sits in a page.
 */
export function exactKey(key: readonly string[], row: SourceRow): boolean {
  return key.every((column) => literal(row[column]) !== null);
}

/** The `or` query parameter selecting rows whose key sorts after `last`'s, or null when it cannot. */
export function afterKeyFilter(key: readonly string[], last: SourceRow): string | null {
  const values = key.map((column) => literal(last[column]));
  if (values.some((value) => value === null)) return null;
  const branches = key.map((column, i) => {
    const equal = key.slice(0, i).map((prior, j) => `${prior}.eq.${values[j]}`);
    const after = `${column}.gt.${values[i]}`;
    return equal.length === 0 ? after : `and(${[...equal, after].join(",")})`;
  });
  return `or=${encodeURIComponent(`(${branches.join(",")})`)}`;
}

/** A row's key as one comparable string. */
export function keyIdentity(key: readonly string[], row: SourceRow): string {
  return JSON.stringify(key.map((column) => row[column] ?? null));
}
