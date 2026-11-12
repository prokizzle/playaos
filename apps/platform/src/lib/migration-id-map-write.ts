import type { IdMapEntry } from "./migration-id-map";

/**
 * The id-map entries a row writer records with its rows, in the same transaction (playa-0i3qp.11.115).
 * `entries` covers every row sent; only those whose `targetId` was actually inserted are recorded.
 */
export interface IdMapWrite {
  mapKey: string;
  entries: readonly { sourceUuid: string; targetId: string }[];
}

/**
 * The entries of `idMap` whose target row was inserted. A conflict-ignored row (its PK already
 * existed and was not ours) gets no mapping, so a re-run re-attempts it rather than skipping it forever.
 */
export function insertedEntries(idMap: IdMapWrite, insertedIds: readonly string[]): IdMapEntry[] {
  const inserted = new Set(insertedIds);
  return idMap.entries
    .filter((e) => inserted.has(e.targetId))
    .map((e) => ({ sourceTable: idMap.mapKey, sourceUuid: e.sourceUuid, targetId: e.targetId }));
}
