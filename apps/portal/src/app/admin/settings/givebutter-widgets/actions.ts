"use server";

import { dbAdmin } from "@playa-os/db/client";
import { givebutterWidgets } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import {
  assertValidTierKey,
  assertValidWidgetCategory,
  assertValidWidgetId,
  type WidgetCategory,
} from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { resolveRenderedAdminEvent } from "@/lib/request-event-context";
import { assertGivebutterWidgetWritable } from "@/lib/row-event-writable";

/** The scope the widget form was rendered for: one event, or the annual (event-less) year. */
export interface WidgetScope {
  eventId: string | null;
  year: number;
}

// The page gates on hasAdminRole("finance"). Server Actions are independently callable POST
// endpoints, so each one re-checks it: requireAdminContext alone admits any delegate, including
// one without the finance role.
async function requireFinanceContext() {
  const ctx = await requireAdminContext();
  if (!(await hasAdminRole("finance"))) throw new ForbiddenError("Finance role required");
  return ctx;
}

export async function upsertWidget(scope: WidgetScope, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireFinanceContext();
      // Never reread the event preference: another tab may have switched events since render.
      // requireFinanceContext threw unless the finance gate passed.
      const selectedEvent = await resolveRenderedAdminEvent(
        delegatedScopeActor({ orgId, profileId, role }, true),
        scope.eventId,
        "manage",
      );
      if (!selectedEvent && !Number.isInteger(scope.year)) throw new ValidationError("Invalid widget year");

      const category = formData.get("category") as string;
      const tierKey = formData.get("tier_key") as string;
      const widgetId = (formData.get("widget_id") as string).trim();
      const label = (formData.get("label") as string)?.trim() || null;
      const year = selectedEvent ? null : scope.year;

      // Contract enforcement
      assertValidWidgetCategory(category);
      assertValidTierKey(category as WidgetCategory, tierKey);
      assertValidWidgetId(widgetId);

      await dbAdmin
        .insert(givebutterWidgets)
        .values({
          category,
          tierKey,
          widgetId,
          label,
          eventId: selectedEvent?.id ?? null,
          year,
          isActive: true,
          updatedAt: new Date().toISOString(),
          orgId,
        })
        .onConflictDoUpdate(
          selectedEvent
            ? {
                target: [
                  givebutterWidgets.orgId,
                  givebutterWidgets.eventId,
                  givebutterWidgets.category,
                  givebutterWidgets.tierKey,
                ],
                targetWhere: isNotNull(givebutterWidgets.eventId),
                set: { widgetId, label, isActive: true, updatedAt: new Date().toISOString() },
              }
            : {
                target: [
                  givebutterWidgets.orgId,
                  givebutterWidgets.category,
                  givebutterWidgets.tierKey,
                  givebutterWidgets.year,
                ],
                targetWhere: isNull(givebutterWidgets.eventId),
                set: { widgetId, label, isActive: true, updatedAt: new Date().toISOString() },
              },
        );

      invalidate.settingsGivebutterWidgets();
    },
    { action: "upsertWidget" },
  );
}

export async function deleteWidget(id: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceContext();
      // An archived event's widgets are read-only (ADR-132). Pre-check: no transaction here.
      await assertGivebutterWidgetWritable(orgId, id);

      await dbAdmin
        .delete(givebutterWidgets)
        .where(and(eq(givebutterWidgets.id, id), eq(givebutterWidgets.orgId, orgId)));

      invalidate.settingsGivebutterWidgets();
    },
    { action: "deleteWidget" },
  );
}

export async function toggleWidget(id: string, isActive: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceContext();
      await assertGivebutterWidgetWritable(orgId, id);

      await dbAdmin
        .update(givebutterWidgets)
        .set({ isActive, updatedAt: new Date().toISOString() })
        .where(and(eq(givebutterWidgets.id, id), eq(givebutterWidgets.orgId, orgId)));

      invalidate.settingsGivebutterWidgets();
    },
    { action: "toggleWidget" },
  );
}
