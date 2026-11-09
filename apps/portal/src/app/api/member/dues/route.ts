import type { NextRequest } from "next/server";

import { selectMemberDuesTier } from "@playa-os/portal-data/dues/select-member-tier";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod";

import { getMemberApiEventScope } from "@/lib/member-api-scope";
import { apiEventScopeError } from "@/lib/request-event-scope";

const selectTierSchema = z.object({
  tier: z.string().min(1),
});

/**
 * POST /api/member/dues
 * Selects a dues tier for the authenticated member, in the request's event scope (ADR-132):
 * `?eventId=` or the configured active camp year, never the server clock. On an event the choice
 * is the member's tier for that event; on the annual path it is the profile's selected tier.
 * Eligibility is checked against the member's commitments, add-ons and transport in that scope.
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

    const scope = await getMemberApiEventScope(user, "read_member_event");
    const scopeError = apiEventScopeError(scope);
    if (scopeError) return scopeError;
    if (scope.kind !== "event" && scope.kind !== "annual") return apiError("Unresolved event scope", 500);

    const selected = await selectMemberDuesTier(
      user.orgId,
      user.id,
      scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year },
      validated.data.tier,
    );

    return apiSuccess({
      selectedTier: validated.data.tier,
      tierName: selected.displayName ?? selected.name,
      amount: selected.amount,
    });
  } catch (error) {
    if (error instanceof EventReadOnlyError) return apiError(error.message, 403);
    // assertEventWritable: an event deleted after the scope resolved. Otherwise the member's profile.
    if (error instanceof NotFoundError) {
      return apiError(error.message.startsWith("Event ") ? "Event not found" : "Profile not found", 404);
    }
    if (error instanceof ValidationError) return apiError(error.message, 400);
    logError(error, { action: "member/dues" });
    return apiError("Failed to select dues tier", 500);
  }
}
