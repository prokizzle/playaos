/**
 * Live target-schema metadata shared by the migration validator and the execute runner
 * (PLA-1307). Schema-only import (`@playa-os/db/schema`) — no postgres client — so both the
 * server-action bundle (validation) and the runner bundle can use one source of truth for what
 * columns a target table actually has.
 */

import {
  applications,
  discountsApplied,
  duesPayments,
  feeAssignments,
  feeTiers,
  givebutterWidgets,
  importantDates,
  memberCampYears,
  payments,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { getTableColumns } from "drizzle-orm";

import type { TargetTableName } from "./migration-mapping-types";

/** Drizzle table objects keyed by the plan's snake_case target-table names. */
export const TARGET_TABLE_OBJECTS = {
  profiles,
  applications,
  member_camp_years: memberCampYears,
  payments,
  dues_payments: duesPayments,
  shelters,
  shelter_assignments: shelterAssignments,
  fee_tiers: feeTiers,
  fee_assignments: feeAssignments,
  givebutter_widgets: givebutterWidgets,
  important_dates: importantDates,
  discounts_applied: discountsApplied,
} as const satisfies Record<TargetTableName, unknown>;

export interface TargetColumnMeta {
  all: Set<string>;
  /** NOT NULL, no default, not generated (the PK `id` is handled via idStrategy). */
  required: Set<string>;
  generated: Set<string>;
  /** `all` minus the GENERATED columns — the columns a same-name source column may auto-copy into. */
  autoCopyable: Set<string>;
}

/** Column metadata for a target table, computed from the live Drizzle schema. */
export function targetColumnMeta(target: TargetTableName): TargetColumnMeta {
  const all = new Set<string>();
  const required = new Set<string>();
  const generated = new Set<string>();
  for (const c of Object.values(getTableColumns(TARGET_TABLE_OBJECTS[target]))) {
    all.add(c.name);
    const isGenerated = (c as { generated?: unknown }).generated != null;
    if (isGenerated) generated.add(c.name);
    if (c.notNull && !c.hasDefault && !isGenerated) required.add(c.name);
  }
  const autoCopyable = new Set([...all].filter((c) => !generated.has(c)));
  return { all, required, generated, autoCopyable };
}
