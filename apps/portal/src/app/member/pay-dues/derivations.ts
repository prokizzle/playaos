import type { CommitmentDef } from "@/components/commitments/commitments-form";
import type { DuesTierInfo } from "@/lib/content";

/** Raw `commitments` row as selected for the page (before union-narrowing). */
export interface CommitmentDefRow {
  id: string;
  name: string;
  eventId: string | null;
  displayName: string;
  description: string | null;
  dataType: string;
  minValue: number | null;
  maxValue: number | null;
}

/**
 * Narrow `dataType` from the DB's `text` to the {@link CommitmentDef} union.
 * The CHECK constraint guarantees one of "integer" | "boolean", but TS sees
 * `string`, so rows with any other value are dropped.
 */
export function narrowCommitmentDefs(rows: CommitmentDefRow[]): CommitmentDef[] {
  return rows
    .filter(
      (r): r is typeof r & { dataType: "integer" | "boolean" } => r.dataType === "integer" || r.dataType === "boolean",
    )
    .map((r) => ({
      id: r.id,
      name: r.name,
      displayName: r.displayName,
      description: r.description,
      dataType: r.dataType,
      minValue: r.minValue,
      maxValue: r.maxValue,
    }));
}

/**
 * Re-key member commitment values by commitment NAME so they match the
 * `rule.field` that the eligibility evaluator expects.
 */
export function keyCommitmentValuesByName(
  defs: CommitmentDef[],
  values: Record<string, number | boolean>,
): Record<string, number | boolean> {
  const byName: Record<string, number | boolean> = {};
  for (const def of defs) {
    if (Object.hasOwn(values, def.id)) {
      byName[def.name] = values[def.id];
    }
  }
  return byName;
}

/**
 * Resolve the member's effective selected tier.
 *
 * F3: If the stored selected tier is now blocked by eligibility, OR is no
 * longer in the active list (e.g. admin deactivated it), drop the selection so
 * the UI forces a re-pick. Defense-in-depth — `saveDuesTier` also re-evaluates
 * eligibility on submit.
 */
export function resolveEffectiveSelectedTier(
  storedSelectedTier: string | null,
  duesTiers: DuesTierInfo[],
  blockedTiers: Record<string, { reasons: string[] }>,
): string | null {
  const storedTierIsActive = storedSelectedTier ? duesTiers.some((t) => t.id === storedSelectedTier) : false;
  return storedSelectedTier && storedTierIsActive && !blockedTiers[storedSelectedTier] ? storedSelectedTier : null;
}
