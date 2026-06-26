/**
 * The concrete {@link RunnerPorts} for the migration execute step (PLA-838 / 207c): the real source
 * PostgREST reader, the Drizzle dynamic writer (conflict-ignore), and the PLA-836 id-map wiring the
 * unit-testable runner core (PLA-837) is parameterized over. Server-only — it holds the source
 * service-role key and writes with the RLS-bypassing `dbAdmin` client.
 */

import "server-only";

import {
  applications,
  dbAdmin,
  discountsApplied,
  duesPayments,
  feeAssignments,
  memberCampYears,
  payments,
  profiles,
  shelterAssignments,
  shelters,
  type Tx,
} from "@playa-os/db";
import { getTableColumns } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import { loadLookup as loadIdMap, recordMappings as recordIdMap } from "./migration-id-map";
import type { TargetTableName } from "./migration-mapping-types";
import type { RunnerPorts, SourceRow, TargetRow } from "./migration-runner";
import type { MigrationSessionPayload } from "./migration-session";
import { normalizeSourceUrl, parseContentRangeCount } from "./migration-source";

/** Maps each plan target table to its Drizzle table for the dynamic insert. */
const TARGET_TABLES: Record<TargetTableName, PgTable> = {
  profiles,
  applications,
  member_camp_years: memberCampYears,
  payments,
  dues_payments: duesPayments,
  shelters,
  shelter_assignments: shelterAssignments,
  fee_assignments: feeAssignments,
  discounts_applied: discountsApplied,
};

/** Source rows are paged in at this size; target rows are inserted in chunks this big. */
const PAGE_SIZE = 1000;
const WRITE_CHUNK = 500;
/** Runaway guard: stop paginating a single source table past this many pages (PAGE_SIZE rows each). */
const MAX_PAGES = 100_000;

/**
 * Build the real {@link RunnerPorts}: source PostgREST read + Drizzle write + PLA-836 id-map. The
 * `session` is the opened (decrypted) migration session — its `projectUrl` is re-validated here so a
 * tampered handle can't redirect the read. `signal` (the request's) aborts in-flight source reads when
 * the client disconnects, complementing the runner's between-table abort check.
 */
export function createRunnerPorts(session: MigrationSessionPayload, signal?: AbortSignal): RunnerPorts {
  const baseUrl = normalizeSourceUrl(session.projectUrl);
  if (!baseUrl) throw new Error("The migration source URL is not a valid Supabase project URL.");
  const { orgId, serviceRoleKey } = session;

  return {
    readSource: (sourceTable) => readSourceRows(baseUrl, serviceRoleKey, sourceTable, signal),
    writeRows: (targetTable, rows) => writeTargetRows(targetTable, rows),
    recordMappings: (mapKey, entries) =>
      dbAdmin.transaction((tx) =>
        recordIdMap(
          tx,
          orgId,
          entries.map((e) => ({ sourceTable: mapKey, sourceUuid: e.sourceUuid, targetId: e.targetId })),
        ),
      ),
    loadLookup: (mapKey) => dbAdmin.transaction((tx) => loadIdMap(tx, orgId, mapKey)),
  };
}

/**
 * Read every row of a source table via PostgREST, paginating with the `Range` header until the
 * server reports no more rows. Same SSRF-safe transport (no redirect follow) + service-role auth as
 * the connect step.
 */
async function readSourceRows(
  baseUrl: string,
  serviceRoleKey: string,
  sourceTable: string,
  signal?: AbortSignal,
): Promise<SourceRow[]> {
  const rows: SourceRow[] = [];
  const path = `${baseUrl}/rest/v1/${encodeURIComponent(sourceTable)}?select=*`;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) {
      throw new Error(`Reading "${sourceTable}" exceeded ${MAX_PAGES} pages — aborting a likely pagination loop.`);
    }
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    let response: Response;
    try {
      response = await fetch(path, {
        method: "GET",
        redirect: "manual",
        signal,
        headers: {
          apikey: serviceRoleKey,
          authorization: `Bearer ${serviceRoleKey}`,
          "range-unit": "items",
          range: `${from}-${to}`,
          prefer: "count=exact",
        },
      });
    } catch (err) {
      // An abort (client disconnect) should propagate as-is, not be masked as a connectivity error.
      if (signal?.aborted) throw err;
      throw new Error(`Could not reach the source while reading "${sourceTable}".`);
    }

    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
      throw new Error(`The source redirected the read for "${sourceTable}"; a direct Supabase URL is required.`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(`The service role key was rejected reading "${sourceTable}".`);
    }
    if (!response.ok && response.status !== 206) {
      throw new Error(`The source returned ${response.status} reading "${sourceTable}".`);
    }

    let batch: unknown;
    try {
      batch = await response.json();
    } catch {
      throw new Error(`The source returned an unreadable body for "${sourceTable}".`);
    }
    if (!Array.isArray(batch)) {
      throw new Error(`The source returned a non-array body for "${sourceTable}".`);
    }
    rows.push(...(batch as SourceRow[]));

    const total = parseContentRangeCount(response.headers.get("content-range"));
    // Stop on a short page (the last one) or once we've read everything the count promised.
    if (batch.length < PAGE_SIZE) break;
    if (total !== null && rows.length >= total) break;
  }
  return rows;
}

/** Insert target rows with conflict-ignore on the PK, chunked, inside one transaction. */
async function writeTargetRows(targetTable: TargetTableName, rows: TargetRow[]): Promise<string[]> {
  if (rows.length === 0) return [];
  const table = TARGET_TABLES[targetTable];
  const insertedIds: string[] = [];
  await dbAdmin.transaction(async (tx) => {
    for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
      insertedIds.push(...(await insertChunk(tx, table, rows.slice(i, i + WRITE_CHUNK))));
    }
  });
  return insertedIds;
}

/**
 * Insert one chunk and return the `id`s of the rows actually written. Rows are built dynamically from
 * the operator's mapping plan, so they can't be statically typed against each target table — the
 * single cast here is the only place that dynamism crosses into Drizzle. `onConflictDoNothing`
 * returns only the inserted rows; projecting just `id` keeps the result small (no full rows over the
 * wire) while letting the runner record an id-map entry for exactly the rows it wrote.
 */
async function insertChunk(tx: Tx, table: PgTable, chunk: TargetRow[]): Promise<string[]> {
  const idColumn = getTableColumns(table).id;
  const inserted = await tx
    .insert(table)
    .values(chunk as unknown as (typeof table.$inferInsert)[])
    .onConflictDoNothing()
    .returning({ id: idColumn });
  return inserted.map((r) => String(r.id));
}
