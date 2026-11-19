/**
 * Live target-schema metadata shared by the migration validator and the execute runner
 * (PLA-1307). Schema-only import (`@playa-os/db/schema`) — no postgres client — so both the
 * server-action bundle (validation) and the runner bundle can use one source of truth for what
 * columns a target table actually has.
 */

import {
  appConfig,
  applicationAuditLogs,
  applications,
  availabilityOverrides,
  bikeInventory,
  bikeRentals,
  bikeTypes,
  bookingLinks,
  checklistCategories,
  checklistItems,
  containers,
  deviceTokens,
  discountCodes,
  discountsApplied,
  dismissedDuplicates,
  documentSignatures,
  documents,
  duesPayments,
  emailBroadcastRecipients,
  emailBroadcasts,
  emailLogs,
  feeAssignments,
  feeTiers,
  givebutterTierMappings,
  givebutterWidgets,
  importantDates,
  interviewBookings,
  interviewerAvailability,
  interviewers,
  meetingDateOptions,
  meetingRsvps,
  meetings,
  memberCampYears,
  memberTagAssignments,
  memberTags,
  packingItemPlacements,
  packingItemStatus,
  packingListCategories,
  packingListItems,
  payments,
  personalItems,
  playaResources,
  profileCalendarFeedTokens,
  profiles,
  refundEvents,
  sapAllocations,
  sapAssignments,
  sapDayAllocations,
  scholarships,
  shelterAssignments,
  shelterPayerRequests,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { getTableColumns } from "drizzle-orm";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";

import { canonicalColumnName, canonicalTargetRow } from "./migration-column-remap";
import type { TargetTableName } from "./migration-mapping-types";

/** Drizzle table objects keyed by the plan's snake_case target-table names. */
export const TARGET_TABLE_OBJECTS = {
  profiles,
  profile_calendar_feed_tokens: profileCalendarFeedTokens,
  applications,
  member_camp_years: memberCampYears,
  payments,
  dues_payments: duesPayments,
  shelters,
  shelter_assignments: shelterAssignments,
  shelter_payer_requests: shelterPayerRequests,
  fee_tiers: feeTiers,
  fee_assignments: feeAssignments,
  givebutter_widgets: givebutterWidgets,
  givebutter_tier_mappings: givebutterTierMappings,
  important_dates: importantDates,
  packing_list_categories: packingListCategories,
  packing_list_items: packingListItems,
  containers,
  packing_item_placements: packingItemPlacements,
  packing_item_status: packingItemStatus,
  personal_items: personalItems,
  checklist_categories: checklistCategories,
  checklist_items: checklistItems,
  member_tags: memberTags,
  member_tag_assignments: memberTagAssignments,
  documents,
  document_signatures: documentSignatures,
  shift_types: shiftTypes,
  shifts,
  shift_signups: shiftSignups,
  interviewers,
  interviewer_availability: interviewerAvailability,
  availability_overrides: availabilityOverrides,
  booking_links: bookingLinks,
  interview_bookings: interviewBookings,
  meetings,
  meeting_date_options: meetingDateOptions,
  meeting_rsvps: meetingRsvps,
  discount_codes: discountCodes,
  scholarships,
  refund_events: refundEvents,
  playa_resources: playaResources,
  sap_allocations: sapAllocations,
  sap_assignments: sapAssignments,
  sap_day_allocations: sapDayAllocations,
  bike_types: bikeTypes,
  bike_inventory: bikeInventory,
  bike_rentals: bikeRentals,
  email_broadcasts: emailBroadcasts,
  email_logs: emailLogs,
  email_broadcast_recipients: emailBroadcastRecipients,
  device_tokens: deviceTokens,
  dismissed_duplicates: dismissedDuplicates,
  app_config: appConfig,
  application_audit_logs: applicationAuditLogs,
  discounts_applied: discountsApplied,
} as const satisfies Record<TargetTableName, unknown>;

/**
 * A plan row of `target` in the shape the writer inserts (`canonicalTargetRow`): DB column names, the
 * property-form alias winning, uuids lowercased. The importer's pre-checks read ids from it.
 */
export function canonicalRowFor(target: TargetTableName, row: Record<string, unknown>): Record<string, unknown> {
  const table: PgTable = TARGET_TABLE_OBJECTS[target];
  return canonicalTargetRow(table, row);
}

/**
 * The DB name a plan's spelling of a `target` column writes (`canonicalColumnName`). Every rule keyed on
 * a column name compares this name, so a property-form alias (`feeTierId`) cannot pass a rule its DB
 * name (`fee_tier_id`) is refused by (#2512, Copilot r4562590121).
 */
export function canonicalColumnFor(target: TargetTableName, column: string): string {
  return canonicalColumnName(TARGET_TABLE_OBJECTS[target], column);
}

/**
 * The columns of `target` whose foreign key points at `profiles.id`, from the live Drizzle schema. An
 * insert takes FOR KEY SHARE on each profile they name, so a writer that also locks an event locks
 * these profiles first (context/knowledge/patterns/event-row-lock-order.md).
 */
export function profileReferenceColumns(target: TargetTableName): string[] {
  return referenceColumns(target, profiles);
}

/**
 * The columns of `target` whose foreign key points at `payments.id`. An insert takes FOR KEY SHARE on
 * each payment they name; a refund holds its payment FOR UPDATE before it reaches an event, so the
 * importer takes these before the profiles and the events (event-row-lock-order.md).
 */
export function paymentReferenceColumns(target: TargetTableName): string[] {
  return referenceColumns(target, payments);
}

/** Every column of `target` that carries a foreign key, from the live Drizzle schema. */
export function foreignKeyColumns(target: TargetTableName): string[] {
  const columns = new Set<string>();
  for (const fk of getTableConfig(TARGET_TABLE_OBJECTS[target]).foreignKeys)
    for (const local of fk.reference().columns) columns.add(local.name);
  return [...columns].sort();
}

/** Each importer target's plan name, by its Drizzle table object. */
const TARGET_NAME_OF = new Map<PgTable, TargetTableName>(
  Object.entries(TARGET_TABLE_OBJECTS).map(([name, table]) => [table as PgTable, name as TargetTableName]),
);

/**
 * The columns of `target` whose foreign key names a row of another importer target, with that parent
 * table, from the live Drizzle schema (playa-0i3qp.11.5.13, #2512). Such a value must come through
 * the parent's own import (`migration-owned-references.ts`): an id that merely exists in the org may
 * be the wrong row. A composite key's `org_id` part is not a reference; only the part naming `id` is.
 */
export function ownedReferenceColumns(target: TargetTableName): ReadonlyMap<string, TargetTableName> {
  const owned = new Map<string, TargetTableName>();
  for (const fk of getTableConfig(TARGET_TABLE_OBJECTS[target]).foreignKeys) {
    const ref = fk.reference();
    const parent = TARGET_NAME_OF.get(ref.foreignTable);
    if (!parent) continue;
    ref.foreignColumns.forEach((foreign, i) => {
      const local = ref.columns[i];
      if (foreign.name === "id" && local) owned.set(local.name, parent);
    });
  }
  return owned;
}

function referenceColumns(target: TargetTableName, foreignTable: PgTable): string[] {
  const columns = new Set<string>();
  for (const fk of getTableConfig(TARGET_TABLE_OBJECTS[target]).foreignKeys) {
    const ref = fk.reference();
    if (ref.foreignTable !== foreignTable) continue;
    ref.foreignColumns.forEach((foreign, i) => {
      const local = ref.columns[i];
      if (foreign.name === "id" && local) columns.add(local.name);
    });
  }
  return [...columns].sort();
}

export interface TargetColumnMeta {
  all: Set<string>;
  /** NOT NULL, no default, not generated (the PK `id` is handled via idStrategy). */
  required: Set<string>;
  generated: Set<string>;
  /**
   * `all` minus the GENERATED columns. A mapping's auto-copy targets also leave out the references to
   * an imported parent: `autoCopyTargets` in `migration-owned-references.ts`.
   */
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
