import type { Tx } from "@playa-os/db";
import { migrationIdMap } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

/**
 * Read/write helpers for `migration_id_map` (PLA-836 / 207a) — the persistent source→target id map
 * the migration execute engine relies on. It gives the runner two things: re-run idempotency (a
 * source row already mapped is skipped) and cross-run FK resolution (seeds the in-memory lookup the
 * 833 resolvers consume, including rows imported in a prior run). All calls take a transaction so
 * the runner can compose them with its inserts; writes go through `dbAdmin` (RLS-bypassing).
 */

export interface IdMapEntry {
  sourceTable: string;
  sourceUuid: string;
  targetId: string;
}

/** Record source→target id mappings. Idempotent: a row already mapped for this org is left as-is. */
export async function recordMappings(tx: Tx, orgId: string, entries: IdMapEntry[]): Promise<void> {
  if (entries.length === 0) return;
  await tx
    .insert(migrationIdMap)
    .values(
      entries.map((e) => ({
        orgId,
        sourceTable: e.sourceTable,
        sourceUuid: e.sourceUuid,
        targetId: e.targetId,
      })),
    )
    .onConflictDoNothing({
      target: [migrationIdMap.orgId, migrationIdMap.sourceTable, migrationIdMap.sourceUuid],
    });
}

/**
 * Every `sourceUuid → targetId` mapping recorded for one source table. The runner uses it to seed
 * the 833 resolver's lookup and to skip source rows it already imported on an earlier run.
 */
export async function loadLookup(tx: Tx, orgId: string, sourceTable: string): Promise<Map<string, string>> {
  const rows = await tx
    .select({ sourceUuid: migrationIdMap.sourceUuid, targetId: migrationIdMap.targetId })
    .from(migrationIdMap)
    .where(and(eq(migrationIdMap.orgId, orgId), eq(migrationIdMap.sourceTable, sourceTable)));
  return new Map(rows.map((r) => [r.sourceUuid, r.targetId]));
}

/** Whether any import recorded an id mapping for the org (a row of any key). */
export async function hasMappings(tx: Tx, orgId: string): Promise<boolean> {
  const rows = await tx
    .select({ orgId: migrationIdMap.orgId })
    .from(migrationIdMap)
    .where(eq(migrationIdMap.orgId, orgId))
    .limit(1);
  return rows.length > 0;
}
