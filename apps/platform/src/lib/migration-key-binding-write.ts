/**
 * The write half of key bindings (#2512): every writer that records id-map rows under a plan's key
 * calls {@link bindKey} in the same fenced transaction. The rules live in `migration-key-bindings.ts`.
 */

import "server-only";

import { migrationIdMap, type Tx } from "@playa-os/db";
import { and, eq } from "drizzle-orm";

import { recordMappings as recordIdMap } from "./migration-id-map";
import {
  isReservedKey,
  KEY_TABLE_KEY,
  knownKeyTable,
  tableBindingId,
  tableOfBindingId,
} from "./migration-key-bindings";
import type { TargetTableName } from "./migration-mapping-types";
import { RunPrerequisiteError } from "./migration-run-errors";

/**
 * Bind `key` to `table` in `tx`, the transaction writing the first rows under it (#2512), or confirm
 * the binding an earlier write made. A key bound to another table refuses the write, so a run that
 * got past the preflight (a concurrent binding, a stale plan) still never mixes two tables under one
 * key. Reserved keys are the importer's own and take no binding.
 */
export async function bindKey(tx: Tx, orgId: string, key: string, table: TargetTableName): Promise<void> {
  if (isReservedKey(key)) return;
  const known = knownKeyTable(key);
  if (known && known !== table)
    throw new RunPrerequisiteError(
      "key_conflict",
      `id map key "${key}" belongs to ${known}; ${table} may not write under it.`,
    );
  await recordIdMap(tx, orgId, [{ sourceTable: KEY_TABLE_KEY, sourceUuid: key, targetId: tableBindingId(table) }]);
  // The id map's (org, source_table, source_uuid) key allows one binding row per key.
  const [row] = await tx
    .select({ targetId: migrationIdMap.targetId })
    .from(migrationIdMap)
    .where(
      and(
        eq(migrationIdMap.orgId, orgId),
        eq(migrationIdMap.sourceTable, KEY_TABLE_KEY),
        eq(migrationIdMap.sourceUuid, key),
      ),
    );
  const boundId = row ? String(row.targetId).toLowerCase() : undefined;
  if (boundId === tableBindingId(table)) return;
  const bound = boundId ? tableOfBindingId(boundId) : null;
  throw new RunPrerequisiteError(
    "key_conflict",
    `id map key "${key}" names ${bound ?? "another table's"} rows from an earlier import; ${table} may not write under it.`,
  );
}
