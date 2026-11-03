import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { shelters } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { getRequestEventContext } from "@/lib/request-event-context";

/**
 * GET /api/member/shelters?ownerId=<profileId>
 * Returns shelters owned by a given member for the selected event.
 * Used by the onboarding wizard's "join a shelter" path.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireOrgContext();
    const selectedEvent = await getRequestEventContext(
      { orgId: auth.orgId, profileId: auth.profileId, role: auth.role },
      "read_member_event",
      { allowEvent: (event) => event.status === "published" },
    );
    if (!selectedEvent) return apiError("Select an event first", 400);
    const { searchParams } = new URL(request.url);
    const ownerId = searchParams.get("ownerId");

    if (!ownerId) {
      return apiError("ownerId is required", 400);
    }

    const orgId = auth.orgId;

    const rows = await dbAdmin
      .select({
        id: shelters.id,
        name: shelters.name,
        shelterType: shelters.shelterType,
      })
      .from(shelters)
      .where(and(eq(shelters.ownerUserId, ownerId), eq(shelters.eventId, selectedEvent.id), eq(shelters.orgId, orgId)));

    return apiSuccess({
      shelters: rows.map((s) => ({
        id: s.id,
        name: s.name ?? null,
        shelterType: s.shelterType,
      })),
    });
  } catch (err) {
    if (err instanceof AuthError) return apiError(err.message, 401);

    logError(err, { action: "member/shelters" });
    return apiError("Failed to fetch shelters", 500);
  }
}
