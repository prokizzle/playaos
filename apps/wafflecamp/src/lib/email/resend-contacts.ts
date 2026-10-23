import { logError } from "@/lib/errors/logger";

import { enqueueResend, getResend } from "./resend-client";

export interface ContactSyncResult {
  synced: number;
  failed: number;
  skipped?: boolean;
  message?: string;
}

/** Admin-triggered contact sync placeholder while no contact destination is configured. */
export async function syncAllContacts(): Promise<ContactSyncResult> {
  return {
    synced: 0,
    failed: 0,
    skipped: true,
    message: "Contact sync is not configured.",
  };
}

/**
 * One-time setup: create contact properties and segments in Resend.
 * Returns segment IDs to store in environment variables.
 *
 * Safe to re-run — properties that already exist will log a warning and continue.
 * Segments are always created fresh (Resend allows duplicate names), so only run
 * segment creation once or delete old segments in the Resend dashboard first.
 */
export async function setupResendContactSync(): Promise<{
  segmentIds: Record<string, string>;
  failedSegments: string[];
}> {
  const resend = getResend();

  // Create contact properties
  const propertyDefs = [
    { key: "has_paid_base_dues", type: "string" as const, fallbackValue: "false" },
    { key: "has_paid_rv_dues", type: "string" as const, fallbackValue: "false" },
    { key: "owns_rv_shelter", type: "string" as const, fallbackValue: "false" },
    { key: "shelter_type", type: "string" as const, fallbackValue: "none" },
    { key: "member_status", type: "string" as const, fallbackValue: "unknown" },
    { key: "role", type: "string" as const, fallbackValue: "member" },
    { key: "is_attending", type: "string" as const, fallbackValue: "false" },
    { key: "has_logged_in", type: "string" as const, fallbackValue: "false" },
    { key: "ticket_status", type: "string" as const, fallbackValue: "unknown" },
    { key: "is_build_week", type: "string" as const, fallbackValue: "false" },
    { key: "attending_summer_camp", type: "string" as const, fallbackValue: "false" },
    { key: "has_unsigned_documents", type: "string" as const, fallbackValue: "false" },
  ];

  for (const prop of propertyDefs) {
    const { error } = await enqueueResend(() => resend.contactProperties.create(prop));
    if (error) {
      // Property may already exist — log but continue
      logError(error.message, { action: "setupResendContactSync.property", extra: { key: prop.key } });
    }
  }

  // Create segments — keys derived from shared SEGMENT_KEYS / SEGMENT_LABELS
  const { SEGMENT_KEYS, SEGMENT_LABELS } = await import("@/types/segments");
  const segmentDefs = SEGMENT_KEYS.map((key) => ({ name: SEGMENT_LABELS[key], envKey: key }));

  const segmentIds: Record<string, string> = {};
  const failedSegments: string[] = [];

  for (const seg of segmentDefs) {
    const { data, error } = await enqueueResend(() => resend.segments.create({ name: seg.name }));
    if (error) {
      logError(error.message, { action: "setupResendContactSync.segment", extra: { name: seg.name } });
      segmentIds[seg.envKey] = "";
      failedSegments.push(seg.name);
    } else {
      segmentIds[seg.envKey] = data?.id ?? "";
    }
  }

  return { segmentIds, failedSegments };
}
