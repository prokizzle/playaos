/**
 * Read a whole source table through PostgREST (playa-0i3qp.11.5.13, rounds ten to twelve). Import
 * and finalize share this reader, so it must never treat a short or shifted read as the whole table.
 *
 * A keyed table is read by keyset paging: ordered by its primary key, each page after the first asks
 * for the keys after the last one read, until a page comes back empty. A row that exists for the
 * whole read cannot be skipped by inserts or deletes elsewhere, and the source's `max-rows` cap only
 * makes pages smaller. An exact count (`Prefer: count=exact`) is taken before the first page and
 * after the last; the rows read must equal both, and they must equal each other, or the read fails
 * with `source_read_unstable` (a missing count fails with `source_read_truncated`). A key read twice
 * fails the same way. The caller may retry the whole read.
 *
 * Verification (finalize and its listing) adds a second, keys-only pass and requires the same key
 * set. PostgREST offers no snapshot across requests, so this bounds a change during the read but
 * cannot exclude one: a source written between the passes and the certificate can still differ.
 * Verification therefore assumes the source is write-frozen, and the finalize panel tells the
 * operator to freeze source writes first.
 *
 * A table without a primary key (a view) is read in one request, which is one consistent query: it
 * is complete when that page returns as many rows as its count. Needing a second page fails with
 * `source_no_primary_key`, as does a key the cursor filter cannot express (`migration-source-keyset.ts`).
 */

import { SourceReadError } from "./migration-run-errors";
import type { SourceRow } from "./migration-runner";
import { fetchOpenApiSpec, migrationSourceFetch, parseContentRangeCount, primaryKeyOf } from "./migration-source";
import { afterKeyFilter, exactKey, expressibleKey, keyIdentity } from "./migration-source-keyset";

/** Rows asked for per page. The source may cap a page lower (its `max-rows`). */
export const SOURCE_PAGE_SIZE = 1000;
/** Runaway guard: stop paginating a single source table past this many pages. */
const MAX_PAGES = 100_000;

/** The primary-key columns of a source table; empty when it has none. */
export type SourceKeys = (table: string) => Promise<string[]>;

/** Read each table's primary key from the source's OpenAPI document, fetched once and on first use. */
export function sourceKeysFromSpec(baseUrl: string, serviceRoleKey: string, signal?: AbortSignal): SourceKeys {
  let spec: Promise<unknown> | undefined;
  const load = async () => {
    const result = await fetchOpenApiSpec(baseUrl, serviceRoleKey, signal);
    if (!result.ok) throw new Error(result.error);
    return result.spec;
  };
  return async (table) => {
    spec ??= load();
    try {
      return primaryKeyOf(await spec, table);
    } catch (err) {
      spec = undefined;
      throw err;
    }
  };
}

/** Where a read goes: the source, its key lookup, and the request's abort signal. */
export interface SourceConnection {
  baseUrl: string;
  serviceRoleKey: string;
  keys: SourceKeys;
  signal?: AbortSignal;
}

export interface ReadOptions {
  /** Verification: a second, keys-only pass must return the same key set. */
  verify?: boolean;
}

type FetchInit = { method?: "GET" | "HEAD"; headers?: Record<string, string> };

async function sourceResponse(source: SourceConnection, path: string, table: string, init: FetchInit = {}) {
  const result = await migrationSourceFetch(source.baseUrl, source.serviceRoleKey, path, {
    ...init,
    signal: source.signal,
  });
  if (!result.ok) {
    if (result.reason === "redirected") {
      throw new Error(`The source redirected the read for "${table}"; a direct Supabase URL is required.`);
    }
    if (result.reason === "unauthorized") throw new Error(`The service role key was rejected reading "${table}".`);
    throw new Error(`Could not reach the source while reading "${table}".`);
  }
  const { response } = result;
  if (!response.ok && response.status !== 206) {
    throw new Error(`The source returned ${response.status} reading "${table}".`);
  }
  return response;
}

async function rowsOf(response: Response, table: string): Promise<SourceRow[]> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(`The source returned an unreadable body for "${table}".`);
  }
  if (!Array.isArray(body)) throw new Error(`The source returned a non-array body for "${table}".`);
  return body as SourceRow[];
}

const truncated = (table: string, why: string) =>
  new SourceReadError("source_read_truncated", table, `The read of "${table}" was incomplete: ${why}.`);

const unstable = (table: string, why: string) =>
  new SourceReadError(
    "source_read_unstable",
    table,
    `The source changed while "${table}" was read, so the read was refused: ${why}. Try again.`,
  );

const noKey = (table: string, why: string) =>
  new SourceReadError("source_no_primary_key", table, `"${table}" cannot be paged: ${why}.`);

const countOf = (response: Response, table: string): number => {
  const total = parseContentRangeCount(response.headers.get("content-range"));
  if (total === null) throw truncated(table, "the source reported no row count");
  return total;
};

/** The table's exact row count, without reading its rows. */
async function countRows(source: SourceConnection, table: string): Promise<number> {
  const path = `${encodeURIComponent(table)}?select=*`;
  return countOf(
    await sourceResponse(source, path, table, { method: "HEAD", headers: { prefer: "count=exact" } }),
    table,
  );
}

/** A keyless table: complete only when its one page holds its whole count. */
async function readSinglePage(source: SourceConnection, table: string): Promise<SourceRow[]> {
  const response = await sourceResponse(source, `${encodeURIComponent(table)}?select=*`, table, {
    headers: { "range-unit": "items", range: `0-${SOURCE_PAGE_SIZE - 1}`, prefer: "count=exact" },
  });
  const total = countOf(response, table);
  const rows = await rowsOf(response, table);
  if (rows.length < total) throw noKey(table, "it has more rows than one page and no primary key");
  if (rows.length > total) throw unstable(table, `it returned ${rows.length} rows against a count of ${total}`);
  return rows;
}

/** One keyset pass selecting `select`, ordered by `key`, until a page comes back empty. */
async function keysetPass(source: SourceConnection, table: string, key: string[], select: string) {
  const base = `${encodeURIComponent(table)}?select=${select}&order=${key.map((c) => `${c}.asc`).join(",")}&limit=${SOURCE_PAGE_SIZE}`;
  const rows: SourceRow[] = [];
  const seen = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await rowsOf(await sourceResponse(source, after ? `${base}&${after}` : base, table), table);
    const last = batch.at(-1);
    if (!last) return rows;
    for (const row of batch) {
      if (!exactKey(key, row)) throw noKey(table, "a primary key value cannot be read exactly");
      const identity = keyIdentity(key, row);
      if (seen.has(identity)) throw unstable(table, "a page repeated a row already read");
      seen.add(identity);
    }
    rows.push(...batch);
    after = afterKeyFilter(key, last);
    if (after === null) throw noKey(table, "a primary key value cannot be carried in a page filter");
  }
  throw new Error(`Reading "${table}" exceeded ${MAX_PAGES} pages — aborting a likely pagination loop.`);
}

function sameKeys(key: string[], rows: SourceRow[], again: SourceRow[]): boolean {
  if (rows.length !== again.length) return false;
  const first = new Set(rows.map((row) => keyIdentity(key, row)));
  return again.every((row) => first.has(keyIdentity(key, row)));
}

/** Every row of `table`, or a {@link SourceReadError} when the read cannot show it saw them all. */
export async function readSourceRows(
  source: SourceConnection,
  table: string,
  options: ReadOptions = {},
): Promise<SourceRow[]> {
  const key = await source.keys(table);
  if (key.length === 0) return readSinglePage(source, table);
  if (!expressibleKey(key)) throw noKey(table, "its primary key columns cannot be carried in a page filter");

  const before = await countRows(source, table);
  const rows = await keysetPass(source, table, key, "*");
  const after = await countRows(source, table);
  if (before !== after) throw unstable(table, `its row count moved from ${before} to ${after} during the read`);
  if (rows.length !== before) throw unstable(table, `it returned ${rows.length} rows against a count of ${before}`);
  if (options.verify && !sameKeys(key, rows, await keysetPass(source, table, key, key.join(",")))) {
    throw unstable(table, "a second pass over its keys found a different set");
  }
  return rows;
}
