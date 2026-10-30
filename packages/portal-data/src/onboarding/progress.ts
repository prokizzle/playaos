import { dbAdmin } from "@playa-os/db/client";
import { documents, feeTiers, givebutterWidgets, organizations, profiles, shiftTypes } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { getOnboardingItems } from "./progress-items";
import { buildCompletionMap, selectCompletedOnboardingItems } from "./progress-selectors";
import type { OnboardingItem } from "./progress-types";

export { getOnboardingItems } from "./progress-items";
export type { OnboardingItem } from "./progress-types";

/** Returns full onboarding progress for an org, including completion status. */
export async function getOnboardingProgress(
  orgId: string,
): Promise<{ items: OnboardingItem[]; allComplete: boolean; dismissed: boolean }> {
  const year = new Date().getFullYear();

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
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(givebutterWidgets)
      .where(
        and(eq(givebutterWidgets.orgId, orgId), eq(givebutterWidgets.year, year), isNull(givebutterWidgets.eventId)),
      )
      .then((rows) => Number(rows[0]?.count ?? 0)),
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
  const items = selectCompletedOnboardingItems(itemDefs, completionMap);

  const allComplete = items.every((item) => item.completed);

  return { items, allComplete, dismissed: false };
}
