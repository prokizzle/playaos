/**
 * Per-camp, per-type weekly reminder toggles (PLA-1214).
 * Replaces camp_settings.cron_reminders_enabled / getDefaultOrgId.
 */

import { dbAdmin } from "@playa-os/db/client";
import { reminderSettings } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

export const REMINDER_TYPES = [
  "payment",
  "onboarding",
  "documents",
  "logistics_undecided",
  "photo_avatar",
  "photo_fullsize",
  "attendance_nudge",
] as const;

export type ReminderType = (typeof REMINDER_TYPES)[number];

export function isReminderType(value: string): value is ReminderType {
  return (REMINDER_TYPES as readonly string[]).includes(value);
}

const REMINDER_LABELS: Record<ReminderType, string> = {
  payment: "Payment / dues balance",
  onboarding: "Incomplete onboarding",
  documents: "Unsigned required documents",
  logistics_undecided: "Incomplete logistics profile",
  photo_avatar: "Missing directory photo",
  photo_fullsize: "Full-size directory photo",
  attendance_nudge: "Undecided attendance",
};

export function reminderTypeLabel(type: ReminderType): string {
  return REMINDER_LABELS[type];
}

/** Ensure all seven type rows exist for the org (default enabled=false). */
async function ensureReminderRows(orgId: string): Promise<void> {
  const now = new Date().toISOString();
  await dbAdmin
    .insert(reminderSettings)
    .values(REMINDER_TYPES.map((type) => ({ orgId, type, enabled: false, createdAt: now, updatedAt: now })))
    .onConflictDoNothing({ target: [reminderSettings.orgId, reminderSettings.type] });
}

/**
 * Enabled reminder types for a camp. Fail-closed (empty set) on DB errors.
 * Job path: pass orgId from the active-year scan — never getDefaultOrgId.
 */
export async function getEnabledReminderTypes(orgId: string): Promise<Set<ReminderType>> {
  try {
    await ensureReminderRows(orgId);
    const rows = await dbAdmin.query.reminderSettings.findMany({
      where: and(eq(reminderSettings.orgId, orgId), eq(reminderSettings.enabled, true)),
      columns: { type: true },
    });
    return new Set(rows.map((r) => r.type as ReminderType).filter(isReminderType));
  } catch (error) {
    logError(error, { action: "getEnabledReminderTypes", extra: { orgId } });
    return new Set();
  }
}

/** All types with enabled flag for the admin settings page. */
export async function listReminderSettings(
  orgId: string,
): Promise<Array<{ type: ReminderType; enabled: boolean; label: string }>> {
  try {
    await ensureReminderRows(orgId);
    const rows = await dbAdmin.query.reminderSettings.findMany({
      where: eq(reminderSettings.orgId, orgId),
      columns: { type: true, enabled: true },
    });
    const byType = new Map(rows.map((r) => [r.type, r.enabled]));
    return REMINDER_TYPES.map((type) => ({
      type,
      enabled: byType.get(type) === true,
      label: REMINDER_LABELS[type],
    }));
  } catch (error) {
    logError(error, { action: "listReminderSettings", extra: { orgId } });
    return REMINDER_TYPES.map((type) => ({
      type,
      enabled: false,
      label: REMINDER_LABELS[type],
    }));
  }
}

/** Upsert one type. Call from admin-only server action with orgId from requireAdminContext. */
export async function setReminderSetting(
  orgId: string,
  type: ReminderType,
  enabled: boolean,
): Promise<{ error?: string }> {
  try {
    const now = new Date().toISOString();
    await dbAdmin
      .insert(reminderSettings)
      .values({ orgId, type, enabled, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: [reminderSettings.orgId, reminderSettings.type],
        set: { enabled, updatedAt: now },
      });
    return {};
  } catch (error) {
    logError(error, { action: "setReminderSetting", extra: { orgId, type, enabled } });
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }
}
