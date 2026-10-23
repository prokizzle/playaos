import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getGateStatuses } from "@/lib/gates/server";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";

/**
 * GET /api/member/gates
 * Returns gate statuses and requirements for the authenticated member.
 */
export async function GET(request: NextRequest) {
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const gateStatuses = await getGateStatuses(supabase, user.id);

    // Transform to camelCase for mobile consumption
    const transformRequirements = (
      requirements: Array<{ id: string; label: string; status: string; actionUrl?: string; actionLabel?: string }>,
    ) =>
      requirements.map((r) => ({
        id: r.id,
        label: r.label,
        status: r.status,
        actionUrl: r.actionUrl,
        actionLabel: r.actionLabel,
      }));

    return apiSuccess({
      active: {
        gate: gateStatuses.active.gate,
        status: gateStatuses.active.status,
        requirements: transformRequirements(gateStatuses.active.requirements),
        message: gateStatuses.active.message,
      },
      shift: {
        gate: gateStatuses.shift.gate,
        status: gateStatuses.shift.status,
        requirements: transformRequirements(gateStatuses.shift.requirements),
        message: gateStatuses.shift.message,
      },
      shelter: {
        gate: gateStatuses.shelter.gate,
        status: gateStatuses.shelter.status,
        requirements: transformRequirements(gateStatuses.shelter.requirements),
        message: gateStatuses.shelter.message,
      },
      overallReadiness: gateStatuses.overallReadiness,
    });
  } catch (error) {
    logError(error, { action: "member/gates" });
    return apiError("Failed to fetch gate statuses", 500);
  }
}
