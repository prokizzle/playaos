"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { getDefaultOrgId } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import type { DuesTier } from "@/lib/content";
import { isTierAllowedForTransport } from "@/lib/content";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function saveDuesTier(userId: string, tier: DuesTier) {
  const orgId = await getDefaultOrgId();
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
