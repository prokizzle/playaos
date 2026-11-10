"use server";

import { dbAdmin } from "@playa-os/db/client";
import { dailyHeadcount, menuItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { generateKitchenBriefing } from "@playa-os/portal-data/ai";
import { readEventWindow } from "@playa-os/portal-data/email/event-windows";
import {
  type KitchenBriefingHeadcount,
  type KitchenBriefingMenuItem,
  readEventBriefingHeadcount,
  readEventBriefingMenu,
} from "@playa-os/portal-data/email/send-kitchen-briefing";
import { getEffectiveEventFeatures } from "@playa-os/portal-data/org/event-features";
import { setKitchenBriefingSetting } from "@playa-os/portal-data/settings/kitchen-briefing-settings";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { kitchenRowScope } from "../kitchen-read-scope";

/** A real calendar date in YYYY-MM-DD form: `2030-02-30` and `2030-99-99` are refused. */
const BRIEFING_DATE = z.iso.date();

/** The annual path's menu for one date: the year's event-less rows, as the page lists them. */
async function readAnnualBriefingMenu(
  orgId: string,
  scope: RenderableEventScope,
  date: string,
): Promise<KitchenBriefingMenuItem[]> {
  const rows = await dbAdmin
    .select({ mealType: menuItems.mealType, name: menuItems.name, description: menuItems.description })
    .from(menuItems)
    .where(
      and(
        eq(menuItems.orgId, orgId),
        eq(menuItems.isActive, true),
        kitchenRowScope(menuItems, scope),
        eq(menuItems.date, date),
      ),
    )
    // The scheduled email's order (readEventBriefingMenu), so the AI input is stable.
    .orderBy(asc(menuItems.mealType), asc(menuItems.name), asc(menuItems.id));
  return rows.map((m) => ({ meal_type: m.mealType, name: m.name, description: m.description }));
}

/** The annual path's headcount for one date, from the camp-year view the page reads. */
async function readAnnualBriefingHeadcount(orgId: string, date: string): Promise<KitchenBriefingHeadcount> {
  const [hc] = await dbAdmin
    .select({
      totalPresent: dailyHeadcount.totalPresent,
      vegans: dailyHeadcount.vegans,
      vegetarians: dailyHeadcount.vegetarians,
      glutenFree: dailyHeadcount.glutenFree,
      dairyFree: dailyHeadcount.dairyFree,
      nutAllergies: dailyHeadcount.nutAllergies,
    })
    .from(dailyHeadcount)
    .where(and(eq(dailyHeadcount.orgId, orgId), eq(dailyHeadcount.dateValue, date)))
    .limit(1);
  return {
    total_present: hc?.totalPresent ?? 0,
    vegans: hc?.vegans ?? 0,
    vegetarians: hc?.vegetarians ?? 0,
    gluten_free: hc?.glutenFree ?? 0,
    dairy_free: hc?.dairyFree ?? 0,
    nut_allergies: hc?.nutAllergies ?? 0,
  };
}

/**
 * An admin may preview any day the scheduled email covers: the event's dates plus its phases
 * (readEventWindow, the envelope listPublishedEventWindows uses). An event with no dates yet has
 * no window, so any date is allowed.
 */
async function assertDateInEventWindow(orgId: string, event: { id: string; name: string }, date: string) {
  const window = await readEventWindow(orgId, event.id);
  if (window && (date < window.windowStart || date > window.windowEnd)) {
    throw new ValidationError(`Choose a date within ${event.name} (${window.windowStart} to ${window.windowEnd})`);
  }
}

/**
 * Generate the AI preview for the scope the page rendered (ADR-132, playa-0i3qp.11.17). The menu
 * and headcount are re-read on the server for that scope and date, never taken from the client.
 * For an event they are the scheduled email's own reads (readEventBriefingMenu and
 * readEventBriefingHeadcount), so the preview briefs exactly what runEventKitchenBriefing would
 * send for that event's local date. Another event in the same year never contributes a row.
 */
export async function generateBriefingAction(input: { scopeToken: string; date: string }) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireAdminContext();
      // The page's gate: operations delegates are admitted, and the scope check below relies on it.
      if (!(await hasAdminRole("operations"))) throw new ForbiddenError("Operations role required");
      if (!BRIEFING_DATE.safeParse(input.date).success) throw new ValidationError("Choose a valid briefing date");
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, true),
        input.scopeToken,
        "manage",
        // A preview reads and writes nothing, so an archived event's briefing still previews.
        { access: "read" },
      );
      // Gate after scope resolution, on the resolved event's own features.
      const features = await getEffectiveEventFeatures(orgId, scope.kind === "event" ? scope.event.id : null);
      if (!features?.KitchenManagement) throw new NotFoundError("Kitchen briefing");
      if (scope.kind === "event") await assertDateInEventWindow(orgId, scope.event, input.date);

      const [menu, headcount] =
        scope.kind === "event"
          ? await Promise.all([
              readEventBriefingMenu(orgId, scope.event.id, input.date),
              readEventBriefingHeadcount(orgId, scope.event.id, input.date),
            ])
          : await Promise.all([
              readAnnualBriefingMenu(orgId, scope, input.date),
              readAnnualBriefingHeadcount(orgId, input.date),
            ]);
      if (menu.length === 0) throw new ValidationError("No menu is planned for that date");
      return generateKitchenBriefing({ date: input.date, menuItems: menu, headcount });
    },
    { action: "generateBriefingAction" },
  );
}

export async function updateKitchenBriefingSetting(input: {
  enabled: boolean;
  recipientEmail: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { orgId, role } = await requireAdminContext();
      if (role !== "super_admin") {
        throw new ForbiddenError("Only super admins can change kitchen briefing schedule settings");
      }
      const setResult = await setKitchenBriefingSetting(orgId, {
        enabled: input.enabled,
        recipientEmail: input.recipientEmail,
      });
      if (setResult.error) throw new ValidationError(setResult.error);
      invalidate.adminKitchen();
    },
    { action: "updateKitchenBriefingSetting" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
