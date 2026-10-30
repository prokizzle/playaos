import { dbAdmin } from "@playa-os/db/client";
import { givebutterWidgets } from "@playa-os/db/schema";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { VALID_TIER_KEYS } from "../contracts/givebutter-widget-keys";
import { getActiveYear } from "../queries/active-year";
import { SettingsError } from "./admin";
export const widgetOperationSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("upsert"),
      category: z.enum(["dues", "rv_addon", "donation"]),
      tierKey: z.string(),
      widgetId: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9]+$/),
      label: z.string().nullable(),
    })
    .strict()
    .refine((value) => VALID_TIER_KEYS[value.category].includes(value.tierKey), "Invalid widget tier key"),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("toggle"), id: z.string().uuid(), isActive: z.boolean() }).strict(),
]);
export async function getAdminWidgets(orgId: string) {
  const active = await getActiveYear(orgId);
  if (!active) throw new SettingsError("conflict", "No active camp year");
  const widgets = await dbAdmin
    .select({
      id: givebutterWidgets.id,
      category: givebutterWidgets.category,
      tierKey: givebutterWidgets.tierKey,
      widgetId: givebutterWidgets.widgetId,
      label: givebutterWidgets.label,
      isActive: givebutterWidgets.isActive,
      year: givebutterWidgets.year,
    })
    .from(givebutterWidgets)
    .where(
      and(
        eq(givebutterWidgets.orgId, orgId),
        eq(givebutterWidgets.year, active.year),
        isNull(givebutterWidgets.eventId),
      ),
    )
    .orderBy(asc(givebutterWidgets.category), asc(givebutterWidgets.tierKey));
  return { year: active.year, widgets };
}
export async function updateAdminWidget(orgId: string, operation: z.infer<typeof widgetOperationSchema>) {
  if (operation.action === "upsert") {
    const active = await getActiveYear(orgId);
    if (!active) throw new SettingsError("conflict", "No active camp year");
    const { action: _action, ...input } = operation;
    const values = { ...input, orgId, year: active.year, isActive: true, updatedAt: new Date().toISOString() };
    await dbAdmin
      .insert(givebutterWidgets)
      .values(values)
      .onConflictDoUpdate({
        target: [
          givebutterWidgets.orgId,
          givebutterWidgets.category,
          givebutterWidgets.tierKey,
          givebutterWidgets.year,
        ],
        targetWhere: isNull(givebutterWidgets.eventId),
        set: { widgetId: input.widgetId, label: input.label, isActive: true, updatedAt: values.updatedAt },
      });
  } else {
    const where = and(eq(givebutterWidgets.orgId, orgId), eq(givebutterWidgets.id, operation.id));
    const rows =
      operation.action === "delete"
        ? await dbAdmin.delete(givebutterWidgets).where(where).returning({ id: givebutterWidgets.id })
        : await dbAdmin
            .update(givebutterWidgets)
            .set({ isActive: operation.isActive, updatedAt: new Date().toISOString() })
            .where(where)
            .returning({ id: givebutterWidgets.id });
    if (!rows.length) throw new SettingsError("not_found", "Widget not found");
  }
  return { success: true as const };
}
