import type { DryRunRow } from "./migration-dry-run";
import type { MappingPlan } from "./migration-mapping-types";

const REQUIRED_PRESERVATION: Record<string, string> = {
  contract_sections:
    "Preserve ordered editable contract sections and historical signature content before switching documents.",
  user_profiles:
    "Preserve email suppression and both unsubscribe and bounce timestamps before enabling outbound email.",
  pack_bins:
    "Import bin names and ownership before switching packing organizers. Report dropped transport and ordering metadata and expanded visibility across years, including empty bins.",
  pack_bin_items: "Remap bin contents to the member's containers and canonical packing item identities.",
  member_packing_items: "Preserve each member's packing status and notes for the original camp year.",
  member_custom_packing_items: "Preserve personal packing items, their categories, status, notes, and bin assignments.",
  refund_events:
    "Preserve the Givebutter refund inbox and admin payment links before moving refund webhooks to PlayaOS.",
  availability_overrides: "Preserve interviewer date blocks and extra hours before switching interview booking.",
};

export interface WafflesMigrationReadinessIssue {
  sourceTable: string;
  sourceRows: number | null;
  message: string;
}

/** Missing mappings are cutover gaps, not authorization to discard member data. */
export function getWafflesMigrationReadiness(plan: MappingPlan, rows: DryRunRow[]): WafflesMigrationReadinessIssue[] {
  if (plan.sourceProfile !== "wafw") return [];
  return rows.flatMap((row) => {
    const message = REQUIRED_PRESERVATION[row.sourceTable];
    if (!message || row.status === "migrate" || row.sourceRows === 0) return [];
    return [{ sourceTable: row.sourceTable, sourceRows: row.sourceRows, message }];
  });
}
