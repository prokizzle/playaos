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
import { getDuesTiers } from "@/lib/dues-tiers";

export async function saveDuesTier(tier: DuesTier) {
  const { orgId, userId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Fetch transport mode + per-org dues tiers (needed for transport-floor check)
  const [campYear, tiers] = await Promise.all([
    db.query.memberCampYears.findFirst({
      columns: { transportMode: true },
      where: and(
        eq(memberCampYears.userId, userId),
        eq(memberCampYears.year, currentYear),
        eq(memberCampYears.orgId, orgId),
      ),
    }),
    getDuesTiers(currentYear, orgId),
  ]);

  // Reject tiers not configured for this org (the action receives a string from
  // the client form; without this guard a direct invocation could persist any slug).
  if (!tiers.some((t) => t.id === tier)) {
    return { error: "Selected tier is not available for your camp." };
  }

  if (!isTierAllowedForTransport(tier, campYear?.transportMode ?? null, tiers)) {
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
