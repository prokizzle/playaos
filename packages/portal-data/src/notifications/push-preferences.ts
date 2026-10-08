import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema/profiles";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

export const pushPreferencesSchema = z.object({
  shift_reminders: z.boolean(),
  event_updates: z.boolean(),
  camp_announcements: z.boolean(),
  payment_reminders: z.boolean(),
  document_requests: z.boolean(),
});
export const pushPreferencesPatchSchema = pushPreferencesSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "No preferences to update" });
export type PushPreferences = z.infer<typeof pushPreferencesSchema>;

export function normalizePushPreferences(value: unknown): PushPreferences {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return {
    shift_reminders: typeof record.shift_reminders === "boolean" ? record.shift_reminders : true,
    event_updates: typeof record.event_updates === "boolean" ? record.event_updates : true,
    camp_announcements: typeof record.camp_announcements === "boolean" ? record.camp_announcements : true,
    payment_reminders: typeof record.payment_reminders === "boolean" ? record.payment_reminders : true,
    document_requests: typeof record.document_requests === "boolean" ? record.document_requests : true,
  };
}

export async function getMemberPushPreferences(orgId: string, profileId: string): Promise<PushPreferences | null> {
  const [profile] = await dbAdmin
    .select({ prefs: profiles.pushNotificationPrefs })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .limit(1);
  return profile ? normalizePushPreferences(profile.prefs) : null;
}

export async function updateMemberPushPreferences(
  orgId: string,
  profileId: string,
  patch: Partial<PushPreferences>,
): Promise<PushPreferences | null> {
  const validated = pushPreferencesPatchSchema.parse(patch);
  return dbAdmin.transaction(async (tx) => {
    const [profile] = await tx
      .select({ prefs: profiles.pushNotificationPrefs })
      .from(profiles)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
      .for("update")
      .limit(1);
    if (!profile) return null;
    const prefs = { ...normalizePushPreferences(profile.prefs), ...validated };
    await tx
      .update(profiles)
      .set({ pushNotificationPrefs: prefs })
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    return prefs;
  });
}
