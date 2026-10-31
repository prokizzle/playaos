import postgres, { type Sql } from "postgres";

import { backfillCanonicalEvents } from "./backfill-canonical-events";
import { backfillEventFinances } from "./backfill-event-finances";
import { backfillEventLogistics } from "./backfill-event-logistics";
import { backfillEventOperations } from "./backfill-event-operations";
import { pathToFileURL } from "node:url";

const rollbackPreflight = new Error("CANONICAL_EVENT_PREFLIGHT_ROLLBACK");

interface PreflightReport {
  mode: "rollback-only";
  stages: { name: string; report: unknown }[];
  blockers: { sourceTable: string; sourceKey: string; orgId: string; reason: string }[];
  cutover: { ready: boolean; unresolvedMappings: number };
}

export async function preflightCanonicalEventBackfill(database: Sql): Promise<PreflightReport> {
  let report: PreflightReport = {
    mode: "rollback-only",
    stages: [],
    blockers: [],
    cutover: { ready: false, unresolvedMappings: 0 },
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
      const blockerRows = await tx<
        { source_table: string; source_key: string; org_id: string; blocking_reason: string }[]
      >`
        SELECT source_table, source_key, org_id, blocking_reason
        FROM public.event_migration_mappings
        WHERE status = 'unresolved'
        ORDER BY org_id, source_table, source_key
        LIMIT 100`;

      report = {
        mode: "rollback-only",
        stages,
        blockers: blockerRows.map((row) => ({
          sourceTable: row.source_table,
          sourceKey: row.source_key,
          orgId: row.org_id,
          reason: row.blocking_reason,
        })),
        cutover: { ready: unresolvedMappings === 0, unresolvedMappings },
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
