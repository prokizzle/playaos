import { dbAdmin } from "@playa-os/db/client";
import { campSettings, feeTiers, organizations, reminderSettings } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { eventScopeFields } from "../org/event-scope-fields";
import { assertEventWritable } from "../org/event-writable";
import type { PaymentReadScope } from "../payments/read-scope";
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
      ...eventScopeFields,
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
/** Fee tiers in a resolved scope: the event's own tiers, or the year's annual (`event_id IS NULL`) tiers. */
export function feeTierScope(scope: PaymentReadScope) {
  return scope.eventId
    ? eq(feeTiers.eventId, scope.eventId)
    : and(eq(feeTiers.year, scope.year), isNull(feeTiers.eventId));
}

/**
 * Operational settings. Fee tiers follow `scope` (ADR-132); slot limits, reminders and the
 * contract letterhead are organization-wide.
 */
export async function getAdminCampSettings(orgId: string, scope: PaymentReadScope) {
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
          feeTierScope(scope),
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
    year: scope.year,
    eventId: scope.eventId ?? null,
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
/** Apply one settings operation. A `fee_tier` edit needs the resolved `scope`, and the tier must be in it. */
export async function updateAdminCampSettings(
  orgId: string,
  profileId: string,
  operation: SettingsOperation,
  scope?: PaymentReadScope,
) {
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
    if (!scope) throw new ValidationError("A fee tier edit needs a resolved event or year");
    await updateFeeTier(orgId, operation, scope, now);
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

/**
 * A fee tier's display name and amount, refused on an archived event inside one transaction
 * (ADR-132, playa-0i3qp.11.2.42). Lock order (event-row-lock-order.md): the tier FOR NO KEY UPDATE,
 * then the event FOR SHARE, then the update. The update changes no foreign-key column, so it runs no
 * RI check and needs no org or profile lock first; NO KEY UPDATE also leaves the FOR KEY SHARE that a
 * fee assignment or Givebutter mapping insert takes on the tier unblocked. A tier missing from the
 * scope is not found without an update: an unlocked UPDATE could match a tier committed after the
 * lock's SELECT and skip the event check.
 */
async function updateFeeTier(
  orgId: string,
  operation: Extract<SettingsOperation, { action: "fee_tier" }>,
  scope: PaymentReadScope,
  now: string,
) {
  await dbAdmin.transaction(async (tx) => {
    const where = and(eq(feeTiers.orgId, orgId), eq(feeTiers.id, operation.id), feeTierScope(scope));
    const [tier] = await tx
      .select({ eventId: feeTiers.eventId })
      .from(feeTiers)
      .where(where)
      .limit(1)
      .for("no key update");
    if (!tier) throw new SettingsError("not_found", "Fee tier not found");
    await assertEventWritable(tx, orgId, tier.eventId);
    await tx
      .update(feeTiers)
      .set({ displayName: operation.displayName, amount: operation.amount.toFixed(2), updatedAt: now })
      .where(where);
  });
}
