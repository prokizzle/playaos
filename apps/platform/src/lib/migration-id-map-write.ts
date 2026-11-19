import type { IdMapEntry } from "./migration-id-map";

/**
 * The id-map entries a row writer records with its rows, in the same transaction (playa-0i3qp.11.115).
 * `entries` covers every row sent; only those whose `targetId` was actually inserted are recorded.
 */
export interface IdMapWrite {
  mapKey: string;
  entries: readonly { sourceUuid: string; targetId: string }[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The entries of `idMap` whose target row was inserted. A conflict-ignored row (its PK already
 * existed and was not ours) gets no mapping, so a re-run re-attempts it rather than skipping it forever.
 *
 * `insertedIds` come from `RETURNING`, so a uuid is lowercase there even when the source wrote it in
 * upper case (the writer lowercases uuid columns, `canonicalTargetRow`). A uuid entry therefore
 * matches case-insensitively and records the id as the database returned it; any other id matches
 * exactly.
 */
export function insertedEntries(idMap: IdMapWrite, insertedIds: readonly string[]): IdMapEntry[] {
  const inserted = new Set(insertedIds);
  const out: IdMapEntry[] = [];
  for (const e of idMap.entries) {
    const targetId = inserted.has(e.targetId)
      ? e.targetId
      : UUID.test(e.targetId) && inserted.has(e.targetId.toLowerCase())
        ? e.targetId.toLowerCase()
        : null;
    if (targetId !== null) out.push({ sourceTable: idMap.mapKey, sourceUuid: e.sourceUuid, targetId });
  }
  return out;
}
