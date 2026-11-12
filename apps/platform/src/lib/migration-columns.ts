/**
 * The importer's column transform: how one source row's mapped columns become target values. The
 * runner writes rows with it and the finalize pending check derives a row's target year with it, so
 * the two never disagree on a year.
 */

import type { ColumnMapping } from "./migration-mapping-types";
import type { SourceRow, TargetRow } from "./migration-runner";
import { applyGenerator, applySplit } from "./migration-transforms";

const str = (v: unknown): string => (v == null ? "" : String(v));

/** Apply a table's column mappings to one source row (FK + id columns are set separately). */
export function applyColumns(columns: ColumnMapping[], source: SourceRow, orgId: string): TargetRow {
  const out: TargetRow = {};
  for (const c of columns) {
    switch (c.kind) {
      case "rename":
      case "copy":
        out[c.targetColumn] = source[c.sourceColumn] ?? null;
        break;
      case "split": {
        const parts = applySplit(c.transform, str(source[c.sourceColumn]));
        c.targetColumns.forEach((col, i) => {
          out[col] = parts[i] ?? "";
        });
        break;
      }
      case "constant":
        out[c.targetColumn] = c.value;
        break;
      case "generated":
        out[c.targetColumn] = applyGenerator(c.generator);
        break;
      case "org_id":
        out[c.targetColumn] = orgId;
        break;
      case "value_map": {
        const raw = source[c.sourceColumn];
        // A source null stays null (a nullable target column); an unmapped non-null value falls back.
        // Without a fallback an unmapped value passes through unchanged (a rename of a few legacy values).
        out[c.targetColumn] = raw == null ? null : (c.map[str(raw)] ?? c.fallback ?? raw);
        break;
      }
      case "drop":
        break;
    }
  }
  return out;
}
