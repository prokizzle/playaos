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
