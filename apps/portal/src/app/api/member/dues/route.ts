import type { NextRequest } from "next/server";

import { db } from "@playa-os/db/client";
import { memberCampYears, profiles } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { isTierAllowedForTransport } from "@/lib/content";
import { getDuesTiers } from "@/lib/dues-tiers";

const selectTierSchema = z.object({
  tier: z.string().min(1),
});

/**
 * POST /api/member/dues
 * Selects a dues tier for the authenticated member.
 * Validates transport_mode restriction against tier eligibility.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const body = await request.json();
    const validated = selectTierSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { tier } = validated.data;
    const currentYear = new Date().getFullYear();
    const orgId = user.orgId;

    const tiers = await getDuesTiers(currentYear, orgId);
    if (!tiers.some((t) => t.id === tier)) {
      return apiError("Invalid tier", 400);
    }

    // Fetch transport mode from member_camp_years to enforce tier restrictions
    const campYear = await db.query.memberCampYears.findFirst({
      columns: { transportMode: true },
      where: and(
        eq(memberCampYears.userId, user.id),
        eq(memberCampYears.year, currentYear),
        eq(memberCampYears.orgId, orgId),
      ),
    });

    const profile = await db.query.profiles.findFirst({
      columns: { id: true, selectedDuesTier: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
    });

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    const transportMode = campYear?.transportMode ?? null;

    if (!isTierAllowedForTransport(tier, transportMode, tiers)) {
      return apiError("Your transport mode requires a minimum Supporter tier", 400);
    }

    // Update the selected tier
    await db
      .update(profiles)
      .set({ selectedDuesTier: tier })
      .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)));

    const tierInfo = tiers.find((t) => t.id === tier);

    return apiSuccess({
      selectedTier: tier,
      tierName: tierInfo?.name ?? tier,
      amount: tierInfo?.amount ?? 0,
    });
  } catch (error) {
    logError(error, { action: "member/dues" });
    return apiError("Failed to select dues tier", 500);
  }
}
