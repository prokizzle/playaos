import { dbAdmin } from "@playa-os/db/client";
import { documents, feeTiers, givebutterWidgets, organizations, profiles, shiftTypes } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { ResolvedReadScope } from "../org/resolved-read-scope";
import { getOnboardingItems } from "./progress-items";
import { buildCompletionMap, selectCompletedOnboardingItems } from "./progress-selectors";
import type { OnboardingItem } from "./progress-types";

export { getOnboardingItems } from "./progress-items";
export type { OnboardingItem } from "./progress-types";

/** Shown on the Givebutter step when the dashboard resolved no scope to count widgets in. */
const CHOOSE_EVENT_DESCRIPTION = "Choose an event to check this step.";

/** Givebutter widgets in the scope: the event's own, or the annual year's that have no event. */
function givebutterScope(scope: ResolvedReadScope) {
  return scope.kind === "event"
    ? eq(givebutterWidgets.eventId, scope.eventId)
    : and(eq(givebutterWidgets.year, scope.year), isNull(givebutterWidgets.eventId));
}

/**
 * Returns full onboarding progress for an org, including completion status. Every step is
 * org-wide except the Givebutter one, which counts widgets in `scope` (ADR-132). With no scope
 * (`null`: the dashboard's year is ambiguous or unset) that step asks for an event and stays
 * incomplete; it is never counted for a year taken from the clock.
 */
export async function getOnboardingProgress(
  orgId: string,
  scope: ResolvedReadScope | null,
): Promise<{ items: OnboardingItem[]; allComplete: boolean; dismissed: boolean }> {
  const org = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { preset: true, onboardingDismissed: true },
  });

  if (!org) {
    logError(new Error(`Org not found for orgId: ${orgId}`), {
      action: "getOnboardingProgress",
      extra: { orgId },
    });
    return { items: [], allComplete: false, dismissed: true };
  }
  if (org.onboardingDismissed) return { items: [], allComplete: false, dismissed: true };

  const preset = org.preset ?? "other";
  const itemDefs = getOnboardingItems(preset);

  const [adminCount, feeCount, givebutterCount, shiftTypeCount, docCount] = await Promise.all([
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(feeTiers)
      .where(eq(feeTiers.orgId, orgId))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    scope
      ? dbAdmin
          .select({ count: sql<number>`count(*)` })
          .from(givebutterWidgets)
          .where(and(eq(givebutterWidgets.orgId, orgId), givebutterScope(scope)))
          .then((rows) => Number(rows[0]?.count ?? 0))
      : 0,
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(shiftTypes)
      .where(eq(shiftTypes.orgId, orgId))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(documents)
      .where(and(eq(documents.orgId, orgId), eq(documents.isActive, true)))
      .then((rows) => Number(rows[0]?.count ?? 0)),
  ]);

  const completionMap = buildCompletionMap({ adminCount, feeCount, givebutterCount, shiftTypeCount, docCount });
  const counted = selectCompletedOnboardingItems(itemDefs, completionMap);
  const items = scope
    ? counted
    : counted.map((item) =>
        item.id === "connect_givebutter" ? { ...item, completed: false, description: CHOOSE_EVENT_DESCRIPTION } : item,
      );

  const allComplete = items.every((item) => item.completed);

  return { items, allComplete, dismissed: false };
}
