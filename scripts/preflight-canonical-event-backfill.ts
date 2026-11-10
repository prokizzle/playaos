import postgres, { type Sql, type TransactionSql } from "postgres";

import { backfillCanonicalEvents } from "./backfill-canonical-events";
import { backfillEventFinances } from "./backfill-event-finances";
import { backfillEventLogistics } from "./backfill-event-logistics";
import { backfillEventOperations } from "./backfill-event-operations";
import { pathToFileURL } from "node:url";

const rollbackPreflight = new Error("CANONICAL_EVENT_PREFLIGHT_ROLLBACK");

interface Blocker {
  sourceTable: string;
  sourceKey: string;
  orgId: string;
  reason: string;
}

/** Up to this many blockers are listed, run-wide and again per org. */
const BLOCKER_LIMIT = 100;

interface PreflightReport {
  mode: "rollback-only";
  stages: { name: string; report: unknown }[];
  blockers: Blocker[];
  cutover: { ready: boolean; unresolvedMappings: number };
  /**
   * Each org's unresolved mappings and its first blockers (playa-0i3qp.11.80). The run-wide list
   * stops at the first orgs by id, so a camp later in that order needs its own.
   */
  byOrg: Record<string, { unresolvedMappings: number; blockers: Blocker[] }>;
}

interface BlockerRow {
  source_table: string;
  source_key: string;
  org_id: string;
  blocking_reason: string;
}

function toBlocker(row: BlockerRow): Blocker {
  return { sourceTable: row.source_table, sourceKey: row.source_key, orgId: row.org_id, reason: row.blocking_reason };
}

async function blockersByOrg(tx: TransactionSql): Promise<PreflightReport["byOrg"]> {
  const counts = await tx<{ org_id: string; count: number }[]>`
    SELECT org_id, count(*)::int AS count FROM public.event_migration_mappings
    WHERE status = 'unresolved' GROUP BY org_id ORDER BY org_id`;
  const rows = await tx<BlockerRow[]>`
    SELECT source_table, source_key, org_id, blocking_reason FROM (
      SELECT source_table, source_key, org_id, blocking_reason,
        row_number() OVER (PARTITION BY org_id ORDER BY source_table, source_key) AS position
      FROM public.event_migration_mappings
      WHERE status = 'unresolved'
    ) ranked
    WHERE position <= ${BLOCKER_LIMIT}
    ORDER BY org_id, source_table, source_key`;
  const blockers = new Map<string, Blocker[]>();
  for (const row of rows) {
    const own = blockers.get(row.org_id);
    if (own) own.push(toBlocker(row));
    else blockers.set(row.org_id, [toBlocker(row)]);
  }
  return Object.fromEntries(
    counts.map((row) => [
      row.org_id,
      { unresolvedMappings: Number(row.count), blockers: blockers.get(row.org_id) ?? [] },
    ]),
  );
}

export async function preflightCanonicalEventBackfill(database: Sql): Promise<PreflightReport> {
  let report: PreflightReport = {
    mode: "rollback-only",
    stages: [],
    blockers: [],
    cutover: { ready: false, unresolvedMappings: 0 },
    byOrg: {},
  };

  try {
    await database.begin(async (tx) => {
      const stages = [
        { name: "canonical-events", report: await backfillCanonicalEvents(tx, true) },
        { name: "applications-documents", report: await backfillEventOperations(tx, true) },
        { name: "finances", report: await backfillEventFinances(tx, true) },
        { name: "logistics", report: await backfillEventLogistics(tx, true) },
      ];
      const rows = await tx<{ count: number }[]>`
        SELECT count(*)::int AS count
        FROM public.event_migration_mappings
        WHERE status = 'unresolved'`;
      const unresolvedMappings = Number(rows[0]?.count ?? 0);
      const blockerRows = await tx<BlockerRow[]>`
        SELECT source_table, source_key, org_id, blocking_reason
        FROM public.event_migration_mappings
        WHERE status = 'unresolved'
        ORDER BY org_id, source_table, source_key
        LIMIT ${BLOCKER_LIMIT}`;

      report = {
        mode: "rollback-only",
        stages,
        blockers: blockerRows.map(toBlocker),
        cutover: { ready: unresolvedMappings === 0, unresolvedMappings },
        byOrg: await blockersByOrg(tx),
      };
      throw rollbackPreflight;
    });
  } catch (error) {
    if (error !== rollbackPreflight) throw error;
  }

  return report;
}

function isLoopbackDatabase(databaseUrl: string): boolean {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl).hostname);
  } catch {
    return false;
  }
}

async function main() {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Rehearsal target is deliberately opt-in and local-only.
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !isLoopbackDatabase(databaseUrl)) {
    throw new Error("Set DATABASE_URL to the task-isolated local Supabase rehearsal database.");
  }
  if (process.argv.includes("--apply")) {
    throw new Error("Preflight is always rollback-only. Apply backfills only through their guarded runners.");
  }
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Prevents accidental use of a developer's default local Supabase stack.
  if (process.env.PLAYAOS_EVENT_PREFLIGHT_ISOLATED !== "1") {
    throw new Error("Set PLAYAOS_EVENT_PREFLIGHT_ISOLATED=1 only for a task-isolated local Supabase stack.");
  }

  const database = postgres(databaseUrl, { max: 1, prepare: false, idle_timeout: 5 });
  try {
    const report = await preflightCanonicalEventBackfill(database);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!report.cutover.ready) process.exitCode = 2;
  } finally {
    await database.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
