import type { TableMapping } from "./migration-mapping-types";

/**
 * Source columns a mapping consumes explicitly (columns, FK remaps, fan-outs, the id strategy).
 * Everything else falls through to the same-name target column via auto-copy. The runner builds rows
 * by this rule and the year attribution reads a row's year by it, so the two cannot disagree.
 */
export function consumedSourceColumns(
  mapping: Pick<TableMapping, "columns" | "fkRemaps" | "fanouts" | "idStrategy">,
): Set<string> {
  const consumed = new Set<string>();
  for (const c of mapping.columns) {
    if (c.kind === "rename" || c.kind === "copy" || c.kind === "split" || c.kind === "drop") {
      consumed.add(c.sourceColumn);
    }
  }
  for (const fk of mapping.fkRemaps) consumed.add(fk.sourceColumn);
  for (const fan of mapping.fanouts ?? []) consumed.add(fan.sourceColumn);
  if (mapping.idStrategy.kind === "source_column" || mapping.idStrategy.kind === "auth_provisioned") {
    consumed.add(mapping.idStrategy.column);
  }
  return consumed;
}
