import { dbAdmin } from "@playa-os/db/client";
import { campSettings, feeTiers, organizations, reminderSettings } from "@playa-os/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { getActiveYear } from "../queries/active-year";
import { REMINDER_TYPES } from "./reminder-settings";
export const letterheadSchema = z.object({
  campName: z.string().trim().min(1),
  legalEntity: z.string().trim().min(1),
  logoUrl: z.string().nullable(),
  addressLines: z.array(z.string().trim()),
  footerText: z.string().nullable(),
});
export const settingsOperationSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("slot_limits"),
      limits: z.partialRecord(
        z.enum(["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"]),
        z.number().int().nonnegative(),
      ),
    })
    .strict(),
  z
    .object({
      action: z.literal("fee_tier"),
      id: z.string().uuid(),
      displayName: z.string().trim().min(1),
      amount: z.number().nonnegative().max(99999999.99),
    })
    .strict(),
  z.object({ action: z.literal("reminder"), type: z.enum(REMINDER_TYPES), enabled: z.boolean() }).strict(),
  letterheadSchema.extend({ action: z.literal("contract") }).strict(),
]);
export type SettingsOperation = z.infer<typeof settingsOperationSchema>;
export class SettingsError extends Error {
  constructor(
    public code: "not_found" | "conflict",
    message: string,
  ) {
    super(message);
  }
}
export async function getAdminCampSettings(orgId: string) {
  const active = await getActiveYear(orgId);
  if (!active) throw new SettingsError("conflict", "No active camp year");
  const [limits, fees, reminders, org] = await Promise.all([
    dbAdmin.query.campSettings.findFirst({
      where: and(eq(campSettings.orgId, orgId), eq(campSettings.key, "shelter_slot_limits_by_type")),
    }),
    dbAdmin
      .select({ id: feeTiers.id, name: feeTiers.name, displayName: feeTiers.displayName, amount: feeTiers.amount })
      .from(feeTiers)
      .where(
        and(
          eq(feeTiers.orgId, orgId),
          eq(feeTiers.year, active.year),
          eq(feeTiers.isActive, true),
          inArray(feeTiers.name, ["rv_30amp", "rv_50amp"]),
        ),
      )
      .orderBy(asc(feeTiers.amount)),
    dbAdmin.query.reminderSettings.findMany({ where: eq(reminderSettings.orgId, orgId) }),
    dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) }),
  ]);
  let slotLimits: Record<string, number> = {};
  try {
    const parsed = z.record(z.string(), z.number().int().nonnegative()).safeParse(JSON.parse(limits?.value ?? "{}"));
    if (parsed.success) slotLimits = parsed.data;
  } catch {
    // Malformed legacy limits behave as unconfigured, matching the admin editor.
  }
  const branding = z.object({ contractTemplate: letterheadSchema.optional() }).safeParse(org?.settings);
  return {
    year: active.year,
    slotLimits,
    feeTiers: fees,
    reminders: REMINDER_TYPES.map((type) => ({
      type,
      enabled: reminders.find((row) => row.type === type)?.enabled ?? false,
    })),
    contract:
      branding.success && branding.data.contractTemplate
        ? branding.data.contractTemplate
        : {
            campName: org?.name ?? "Camp",
            legalEntity: org?.name ?? "Camp",
            logoUrl: null,
            addressLines: [],
            footerText: null,
          },
  };
}
export async function updateAdminCampSettings(orgId: string, profileId: string, operation: SettingsOperation) {
  const now = new Date().toISOString();
  if (operation.action === "slot_limits") {
    const value = JSON.stringify(operation.limits);
    await dbAdmin
      .insert(campSettings)
      .values({ orgId, key: "shelter_slot_limits_by_type", value, updatedBy: profileId, updatedAt: now })
      .onConflictDoUpdate({
        target: [campSettings.orgId, campSettings.key],
        set: { value, updatedBy: profileId, updatedAt: now },
      });
  } else if (operation.action === "fee_tier") {
    const rows = await dbAdmin
      .update(feeTiers)
      .set({ displayName: operation.displayName, amount: operation.amount.toFixed(2), updatedAt: now })
      .where(and(eq(feeTiers.orgId, orgId), eq(feeTiers.id, operation.id)))
      .returning({ id: feeTiers.id });
    if (!rows.length) throw new SettingsError("not_found", "Fee tier not found");
  } else if (operation.action === "reminder") {
    await dbAdmin
      .insert(reminderSettings)
      .values({ orgId, type: operation.type, enabled: operation.enabled, updatedAt: now })
      .onConflictDoUpdate({
        target: [reminderSettings.orgId, reminderSettings.type],
        set: { enabled: operation.enabled, updatedAt: now },
      });
  } else {
    const { action: _action, ...contract } = operation;
    const rows = await dbAdmin
      .update(organizations)
      .set({
        settings: sql`coalesce(${organizations.settings}, '{}'::jsonb) || ${JSON.stringify({ contractTemplate: contract })}::jsonb`,
      })
      .where(eq(organizations.id, orgId))
      .returning({ id: organizations.id });
    if (!rows.length) throw new SettingsError("not_found", "Camp not found");
  }
  return { success: true as const };
}
