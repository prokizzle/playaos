import { dbAdmin } from "@playa-os/db/client";
import { givebutterWidgets } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";

import { VALID_TIER_KEYS } from "../contracts/givebutter-widget-keys";
import { eventScopeFields } from "../org/event-scope-fields";
import type { PaymentReadScope } from "../payments/read-scope";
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
      ...eventScopeFields,
    })
    .strict()
    .refine((value) => VALID_TIER_KEYS[value.category].includes(value.tierKey), "Invalid widget tier key"),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("toggle"), id: z.string().uuid(), isActive: z.boolean() }).strict(),
]);
/** Widgets in a resolved scope: the event's own widgets, or the year's annual (`event_id IS NULL`) widgets. */
function widgetScope(scope: PaymentReadScope) {
  return scope.eventId
    ? eq(givebutterWidgets.eventId, scope.eventId)
    : and(eq(givebutterWidgets.year, scope.year), isNull(givebutterWidgets.eventId));
}

export async function getAdminWidgets(orgId: string, scope: PaymentReadScope) {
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
    .where(and(eq(givebutterWidgets.orgId, orgId), widgetScope(scope)))
    .orderBy(asc(givebutterWidgets.category), asc(givebutterWidgets.tierKey));
  return { year: scope.year, eventId: scope.eventId ?? null, widgets };
}

/**
 * Upsert writes into `scope`: an event widget carries the event and no year (as the portal's widget
 * action writes it), an annual widget its year. Toggle and delete act on one widget by id in the org.
 */
export async function updateAdminWidget(
  orgId: string,
  operation: z.infer<typeof widgetOperationSchema>,
  scope?: PaymentReadScope,
) {
  if (operation.action === "upsert") {
    if (!scope) throw new ValidationError("A widget upsert needs a resolved event or year");
    const { category, tierKey, widgetId, label } = operation;
    const updatedAt = new Date().toISOString();
    const eventId = scope.eventId ?? null;
    const set = { widgetId, label, isActive: true, updatedAt };
    await dbAdmin
      .insert(givebutterWidgets)
      .values({ category, tierKey, orgId, eventId, year: eventId ? null : scope.year, ...set })
      .onConflictDoUpdate(
        eventId
          ? {
              target: [
                givebutterWidgets.orgId,
                givebutterWidgets.eventId,
                givebutterWidgets.category,
                givebutterWidgets.tierKey,
              ],
              targetWhere: isNotNull(givebutterWidgets.eventId),
              set,
            }
          : {
              target: [
                givebutterWidgets.orgId,
                givebutterWidgets.category,
                givebutterWidgets.tierKey,
                givebutterWidgets.year,
              ],
              targetWhere: isNull(givebutterWidgets.eventId),
              set,
            },
      );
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
