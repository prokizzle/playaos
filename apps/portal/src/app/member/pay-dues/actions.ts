"use server";

import { db } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import type { DuesTier } from "@/lib/content";
import { isTierAllowedForTransport } from "@/lib/content";

export async function saveDuesTier(tier: DuesTier) {
  const { orgId, userId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Fetch transport mode from member_camp_years to enforce tier restrictions
  const campYear = await db.query.memberCampYears.findFirst({
    columns: { transportMode: true },
    where: and(
      eq(memberCampYears.userId, userId),
      eq(memberCampYears.year, currentYear),
      eq(memberCampYears.orgId, orgId),
    ),
  });

  if (!isTierAllowedForTransport(tier, campYear?.transportMode ?? null)) {
    return { error: "Your transport mode requires a minimum Supporter tier" };
  }

  try {
    await db
      .update(profiles)
      .set({ selectedDuesTier: tier } as Record<string, unknown>)
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
  } catch (error) {
    logError(error, { action: "saveDuesTier" });
    return { error: "Failed to save tier selection" };
  }

  invalidate.memberPayDues();
  track(userId, EVENTS.DUES_TIER_SELECTED, { tier });
  return { success: true };
}
